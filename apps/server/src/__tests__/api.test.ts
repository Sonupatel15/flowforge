import type { Board, BoardSummary, ConnectionEdge, RoleNode } from '@flowforge/shared';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../app.js';
import { openDatabase } from '../db.js';
import { BoardRepository } from '../repository.js';
import { seedDatabase } from '../seed.js';

type TestApp = ReturnType<typeof createApp>;

function createTestApp(): { app: TestApp; seedBoard: Board } {
  const repo = new BoardRepository(openDatabase(':memory:'));
  const seedBoard = seedDatabase(repo);
  return { app: createApp({ repo }), seedBoard };
}

describe('boards API', () => {
  let app: TestApp;
  let seedBoard: Board;

  beforeEach(() => {
    ({ app, seedBoard } = createTestApp());
  });

  it('lists the seeded Org Overview board', async () => {
    const response = await request(app).get('/api/boards').expect(200);
    const boards = response.body as BoardSummary[];
    expect(boards).toHaveLength(1);
    expect(boards[0]).toMatchObject({ name: 'Org Overview', nodeCount: 7, edgeCount: 12 });
  });

  it('returns a full board with remapped story steps', async () => {
    const response = await request(app).get(`/api/boards/${seedBoard.id}`).expect(200);
    const board = response.body as Board;
    expect(board.nodes.map((node) => node.title)).toContain('Sales & CSM');
    const story = board.stories[0];
    expect(story.name).toBe('Revenue Loss Flow');
    const edgeIds = new Set(board.edges.map((edge) => edge.id));
    const edgeSteps = story.steps.filter((step) => step.targetType === 'edge');
    expect(edgeSteps.every((step) => edgeIds.has(step.targetId))).toBe(true);
  });

  it('creates, renames and deletes a board', async () => {
    const created = await request(app)
      .post('/api/boards')
      .send({ name: 'Revenue Loss Flow' })
      .expect(201);
    const boardId = (created.body as Board).id;

    const renamed = await request(app)
      .put(`/api/boards/${boardId}`)
      .send({ name: 'Renamed board' })
      .expect(200);
    expect((renamed.body as Board).name).toBe('Renamed board');

    await request(app).delete(`/api/boards/${boardId}`).expect(204);
    await request(app).get(`/api/boards/${boardId}`).expect(404);
  });

  it('rejects an invalid board with a clear message', async () => {
    const response = await request(app).post('/api/boards').send({ name: '' }).expect(400);
    expect(response.body.error).toBe('Some fields are invalid.');
    expect(response.body.details[0]).toMatchObject({ path: 'name' });
  });

  it('returns 404 for unknown API routes', async () => {
    await request(app).get('/api/nope').expect(404);
  });
});

describe('nodes and edges API', () => {
  let app: TestApp;
  let seedBoard: Board;

  beforeEach(() => {
    ({ app, seedBoard } = createTestApp());
  });

  it('creates a node with a client-generated id and records the author', async () => {
    const response = await request(app)
      .post(`/api/boards/${seedBoard.id}/nodes`)
      .set('X-User-Name', encodeURIComponent('Asha Rao'))
      .send({ id: 'client-node-1', title: 'Marketing', category: 'revenue' })
      .expect(201);
    const node = response.body as RoleNode;
    expect(node).toMatchObject({ id: 'client-node-1', title: 'Marketing', createdBy: 'Asha Rao' });
  });

  it('rejects a duplicate node id', async () => {
    const existingId = seedBoard.nodes[0].id;
    await request(app)
      .post(`/api/boards/${seedBoard.id}/nodes`)
      .send({ id: existingId, title: 'Copy' })
      .expect(409);
  });

  it('patches a node and validates unknown fields', async () => {
    const nodeId = seedBoard.nodes[0].id;
    const response = await request(app)
      .patch(`/api/nodes/${nodeId}`)
      .send({ inputs: ['a', 'b'], position: { x: 10, y: 20 } })
      .expect(200);
    expect((response.body as RoleNode).inputs).toEqual(['a', 'b']);

    await request(app).patch(`/api/nodes/${nodeId}`).send({ unknown: true }).expect(400);
    await request(app).patch(`/api/nodes/${nodeId}`).send({ category: 'nope' }).expect(400);
  });

  it('deletes a node together with its connected edges', async () => {
    const customer = seedBoard.nodes.find((node) => node.title === 'Customer') as RoleNode;
    await request(app).delete(`/api/nodes/${customer.id}`).expect(204);
    const board = (await request(app).get(`/api/boards/${seedBoard.id}`)).body as Board;
    expect(board.nodes).toHaveLength(6);
    const touchesCustomer = board.edges.some(
      (edge) => edge.source === customer.id || edge.target === customer.id,
    );
    expect(touchesCustomer).toBe(false);
  });

  it('creates, updates and deletes an edge', async () => {
    const [first, second] = seedBoard.nodes;
    const created = await request(app)
      .post(`/api/boards/${seedBoard.id}/edges`)
      .send({ source: first.id, target: second.id, label: 'hello', type: 'feedback' })
      .expect(201);
    const edge = created.body as ConnectionEdge;
    expect(edge).toMatchObject({ label: 'hello', direction: 'one-way', style: 'solid' });

    const updated = await request(app)
      .patch(`/api/edges/${edge.id}`)
      .send({ style: 'dashed', direction: 'two-way' })
      .expect(200);
    expect(updated.body).toMatchObject({ style: 'dashed', direction: 'two-way' });

    await request(app).delete(`/api/edges/${edge.id}`).expect(204);
    await request(app).delete(`/api/edges/${edge.id}`).expect(404);
  });

  it('rejects an edge pointing at a node from another board', async () => {
    const other = (await request(app).post('/api/boards').send({ name: 'Other' })).body as Board;
    const response = await request(app)
      .post(`/api/boards/${other.id}/edges`)
      .send({ source: seedBoard.nodes[0].id, target: seedBoard.nodes[1].id })
      .expect(400);
    expect(response.body.error).toMatch(/does not exist on this board/);
  });

  it('imports a board with fresh ids', async () => {
    const exported = (await request(app).get(`/api/boards/${seedBoard.id}`)).body as Board;
    const imported = await request(app)
      .post('/api/boards')
      .send({
        name: 'Imported',
        nodes: exported.nodes,
        edges: exported.edges,
        stories: exported.stories,
      })
      .expect(201);
    const board = imported.body as Board;
    expect(board.nodes).toHaveLength(7);
    expect(board.edges).toHaveLength(12);
    expect(board.nodes[0].id).not.toBe(exported.nodes[0].id);
    expect(board.stories[0].steps).toHaveLength(exported.stories[0].steps.length);
  });

  it('persists edge color, dotted style, controlPoint, and reviewer comments', async () => {
    const board = (await request(app).post('/api/boards').send({ name: 'Review Board' })).body as Board;
    const n1 = (await request(app).post(`/api/boards/${board.id}/nodes`).send({ title: 'A' })).body;
    const n2 = (await request(app).post(`/api/boards/${board.id}/nodes`).send({ title: 'B' })).body;

    const edge = (
      await request(app)
        .post(`/api/boards/${board.id}/edges`)
        .send({
          source: n1.id,
          target: n2.id,
          style: 'dotted',
          color: '#ec4899',
          controlPoint: { x: 120, y: 80 },
        })
        .expect(201)
    ).body;
    expect(edge.style).toBe('dotted');
    expect(edge.color).toBe('#ec4899');
    expect(edge.controlPoint).toEqual({ x: 120, y: 80 });

    const comment = (
      await request(app)
        .post(`/api/boards/${board.id}/comments`)
        .send({ targetType: 'node', targetId: n1.id, author: 'Alice', text: 'Looks good!' })
        .expect(201)
    ).body;
    expect(comment.author).toBe('Alice');
    expect(comment.resolved).toBe(false);

    const resolved = (
      await request(app)
        .patch(`/api/boards/${board.id}/comments/${comment.id}`)
        .send({ resolved: true })
        .expect(200)
    ).body;
    expect(resolved.resolved).toBe(true);

    const fetched = (await request(app).get(`/api/boards/${board.id}`).expect(200)).body as Board;
    expect(fetched.comments).toHaveLength(1);
    expect(fetched.comments[0].resolved).toBe(true);

    await request(app).delete(`/api/boards/${board.id}/comments/${comment.id}`).expect(204);
    const afterDelete = (await request(app).get(`/api/boards/${board.id}`)).body as Board;
    expect(afterDelete.comments).toHaveLength(0);
  });
});
