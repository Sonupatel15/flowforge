import { BoardRepository, MemoryEventHub, seedDatabase } from '@flowforge/backend';
import type { Board, BoardSummary, ConnectionEdge, RoleNode } from '@flowforge/shared';
import { getRequestListener } from '@hono/node-server';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { createServerApp } from '../app.js';
import { SqliteDatabase } from '../sqliteDatabase.js';
import { LOCAL_CONFIG } from './testConfig.js';

type TestApp = ReturnType<typeof getRequestListener>;

async function createTestApp(): Promise<{ app: TestApp; seedBoard: Board }> {
  const db = new SqliteDatabase(':memory:');
  const app = await createServerApp({ db, config: LOCAL_CONFIG });
  const seedBoard = await seedDatabase(new BoardRepository(db));
  return { app: getRequestListener(app.fetch), seedBoard };
}

describe('boards API', () => {
  let app: TestApp;
  let seedBoard: Board;

  beforeEach(async () => {
    ({ app, seedBoard } = await createTestApp());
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

  it('round-trips story speaker notes and step durations', async () => {
    const nodeId = seedBoard.nodes[0].id;
    const stories = [
      {
        id: 'story-notes',
        name: 'Narrated',
        steps: [
          { id: 'n1', targetType: 'node', targetId: nodeId, title: 'One', caption: '', notes: 'Pause here', durationSec: 20 },
          { id: 'n2', targetType: 'node', targetId: nodeId, title: 'Two', caption: '' },
        ],
      },
    ];
    await request(app).put(`/api/boards/${seedBoard.id}`).send({ stories }).expect(200);
    const response = await request(app).get(`/api/boards/${seedBoard.id}`).expect(200);
    const [first, second] = (response.body as Board).stories[0].steps;
    expect(first).toMatchObject({ notes: 'Pause here', durationSec: 20 });
    expect(second.notes).toBeUndefined();
    expect(second.durationSec).toBeUndefined();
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

  beforeEach(async () => {
    ({ app, seedBoard } = await createTestApp());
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

  it('keeps canvas comment positions and threads replies (deleting the first deletes replies)', async () => {
    const board = (await request(app).post('/api/boards').send({ name: 'Thread Board' })).body as Board;
    const pin = (
      await request(app)
        .post(`/api/boards/${board.id}/comments`)
        .send({ targetType: 'canvas', targetId: null, x: 120, y: 340, author: 'Alice', text: 'Here' })
        .expect(201)
    ).body;
    expect(pin).toMatchObject({ x: 120, y: 340 });

    const reply = (
      await request(app)
        .post(`/api/boards/${board.id}/comments`)
        .send({ author: 'Bob', text: '@Alice agreed', parentId: pin.id })
        .expect(201)
    ).body;
    expect(reply).toMatchObject({ parentId: pin.id, targetType: 'canvas', x: 120, y: 340 });

    const fetched = (await request(app).get(`/api/boards/${board.id}`).expect(200)).body as Board;
    expect(fetched.comments.map((comment) => comment.parentId ?? null)).toEqual([null, pin.id]);

    await request(app).delete(`/api/boards/${board.id}/comments/${pin.id}`).expect(204);
    const afterDelete = (await request(app).get(`/api/boards/${board.id}`)).body as Board;
    expect(afterDelete.comments).toHaveLength(0);
  });

  it('keeps every sheet, node and edge field in server mode (parity with browser mode)', async () => {
    const created = (
      await request(app)
        .post('/api/boards')
        .send({
          name: 'Parity',
          tabColor: '#10b981',
          folder: 'Arch',
          freehandStrokes: [{ id: 's', color: '#ef4444', width: 3, points: [[0, 0], [5, 5]] }],
          customNodeTypes: [{ id: 'dw', label: 'Data Warehouse', color: '#123456', baseCategory: 'database' }],
          customEdgeTypes: [{ id: 'wh', label: 'Webhook', color: '#654321', baseType: 'http' }],
          healthRules: [{ id: 'r1', name: 'DB replicas', kind: 'min-replicas', value: 2, categories: ['database'] }],
          nodes: [
            {
              id: 'a',
              title: 'Lane A',
              shape: 'lane',
              width: 900,
              height: 200,
              zIndex: -20,
            },
            {
              id: 'b',
              title: 'Warehouse',
              shape: 'cylinder',
              category: 'database',
              customType: 'dw',
              sysMeta: { qps: '1k', latencyMs: 9, storage: '', replicas: 2, sla: '', costMonthly: 420 },
              tableColumns: [{ name: 'id', type: 'uuid', pk: true, fk: false }],
              position: { x: 10, y: 20 },
            },
          ],
          edges: [
            {
              id: 'e',
              source: 'a',
              target: 'b',
              customType: 'wh',
              sourceAnchor: { side: 'right', offset: 0.25 },
              targetAnchor: { side: 'left', offset: 0.5 },
            },
          ],
          comments: [
            {
              id: 'c',
              targetType: 'node',
              targetId: 'b',
              author: 'Rev',
              text: 'Check retention',
              resolved: false,
              createdAt: '2026-01-01T00:00:00.000Z',
            },
          ],
        })
        .expect(201)
    ).body as Board;

    const board = (await request(app).get(`/api/boards/${created.id}`).expect(200)).body as Board;
    expect(board).toMatchObject({ tabColor: '#10b981', folder: 'Arch' });
    expect(board.freehandStrokes).toHaveLength(1);
    expect(board.customNodeTypes?.[0].label).toBe('Data Warehouse');
    expect(board.customEdgeTypes?.[0].baseType).toBe('http');
    expect(board.healthRules?.[0]).toMatchObject({ kind: 'min-replicas', value: 2 });

    const lane = board.nodes.find((node) => node.title === 'Lane A') as RoleNode;
    const warehouse = board.nodes.find((node) => node.title === 'Warehouse') as RoleNode;
    expect(lane).toMatchObject({ shape: 'lane', width: 900, height: 200, zIndex: -20 });
    expect(warehouse).toMatchObject({ shape: 'cylinder', customType: 'dw' });
    expect(warehouse.sysMeta?.costMonthly).toBe(420);
    expect(warehouse.tableColumns).toHaveLength(1);
    expect(board.edges[0]).toMatchObject({
      customType: 'wh',
      sourceAnchor: { side: 'right', offset: 0.25 },
      targetAnchor: { side: 'left', offset: 0.5 },
    });
    expect(board.comments).toHaveLength(1);
    expect(board.comments[0].targetId).toBe(warehouse.id);

    const updated = (
      await request(app)
        .put(`/api/boards/${board.id}`)
        .send({ tabColor: null, folder: 'Other', healthRules: [] })
        .expect(200)
    ).body as Board;
    expect(updated).toMatchObject({ tabColor: null, folder: 'Other', healthRules: [] });
    expect(updated.customNodeTypes).toHaveLength(1);

    const summary = ((await request(app).get('/api/boards')).body as BoardSummary[]).find(
      (item) => item.id === board.id,
    );
    expect(summary?.folder).toBe('Other');

    const node = (
      await request(app)
        .patch(`/api/nodes/${warehouse.id}`)
        .send({ shape: 'hexagon', opacity: 60 })
        .expect(200)
    ).body as RoleNode;
    expect(node).toMatchObject({ shape: 'hexagon', opacity: 60, customType: 'dw' });
  });
});

describe('collaboration API', () => {
  let app: TestApp;
  let seedBoard: Board;

  beforeEach(async () => {
    ({ app, seedBoard } = await createTestApp());
  });

  it('stores, returns and clears a voting session on the board', async () => {
    const session = {
      id: 'vote-1',
      emoji: '🗳️',
      votesPerPerson: 3,
      startedBy: 'Ada',
      startedAt: '2026-01-01T10:00:00.000Z',
      endsAt: '2026-01-01T10:05:00.000Z',
      endedAt: null,
    };
    await request(app).put(`/api/boards/${seedBoard.id}`).send({ votingSession: session }).expect(200);
    const saved = (await request(app).get(`/api/boards/${seedBoard.id}`)).body as Board;
    expect(saved.votingSession).toEqual(session);

    const renamed = (
      await request(app).put(`/api/boards/${seedBoard.id}`).send({ name: 'Kept' }).expect(200)
    ).body as Board;
    expect(renamed.votingSession).toEqual(session);

    const cleared = (
      await request(app).put(`/api/boards/${seedBoard.id}`).send({ votingSession: null }).expect(200)
    ).body as Board;
    expect(cleared.votingSession).toBeNull();
  });

  it('relays presence messages without storing them and validates them', async () => {
    const peer = {
      clientId: 'tab-1',
      name: 'Ada',
      cursor: { x: 10, y: 20 },
      view: { x: 0, y: 0, zoom: 1 },
      presenting: null,
      leading: false,
    };
    await request(app)
      .post(`/api/boards/${seedBoard.id}/presence`)
      .send({ kind: 'state', boardId: seedBoard.id, peer })
      .expect(204);
    await request(app)
      .post(`/api/boards/${seedBoard.id}/presence`)
      .send({ kind: 'leave', boardId: 'another-board', clientId: 'tab-1' })
      .expect(400);
    await request(app)
      .post(`/api/boards/${seedBoard.id}/presence`)
      .send({ kind: 'state', boardId: seedBoard.id, peer: { ...peer, cursor: 'nope' } })
      .expect(400);
  });
});

describe('MemoryEventHub presence relay', () => {
  async function firstChunks(response: Response, count: number): Promise<string[]> {
    const reader = (response.body as ReadableStream<Uint8Array>).getReader();
    const decoder = new TextDecoder();
    const chunks: string[] = [];
    while (chunks.length < count) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(decoder.decode(value));
    }
    await reader.cancel();
    return chunks;
  }

  it('sends presence as a named SSE event only to clients of that board', async () => {
    const hub = new MemoryEventHub();
    const streamA = hub.connect('board-a');
    const streamB = hub.connect('board-b');
    expect(streamA.headers.get('content-type')).toBe('text/event-stream');
    hub.publishPresence({ kind: 'leave', boardId: 'board-a', clientId: 'tab-1' });
    hub.publish({
      type: 'board-updated',
      boardId: 'board-b',
      clientId: null,
      actor: null,
      at: '2026-01-01T00:00:00.000Z',
    });

    const [, presence] = await firstChunks(streamA, 2);
    expect(presence).toBe(
      'event: presence\ndata: {"kind":"leave","boardId":"board-a","clientId":"tab-1"}\n\n',
    );
    const [, update] = await firstChunks(streamB, 2);
    expect(update.startsWith('data: ')).toBe(true);
    expect(update.includes('presence')).toBe(false);
    expect(hub.connectionCount('board-a')).toBe(0);
  });
});
