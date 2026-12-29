import type { Board } from '@flowforge/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { createStore, type StoreApi } from 'zustand/vanilla';

import { type GraphState, graphStoreCreator } from '@/store/graphStore';

function emptyBoard(): Board {
  return {
    id: 'board-1',
    name: 'Test board',
    description: '',
    tabColor: null,
    folder: null,
    freehandStrokes: [],
    versions: [],
    stories: [],
    comments: [],
    nodes: [],
    edges: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('graph store', () => {
  let store: StoreApi<GraphState>;

  beforeEach(() => {
    store = createStore<GraphState>()(graphStoreCreator);
    store.getState().loadBoard(emptyBoard());
  });

  it('records who reacted and takes back the right name', () => {
    const node = store.getState().addNode({ position: { x: 0, y: 0 }, title: 'Idea' });
    const id = node?.id ?? '';
    store.getState().toggleReaction(id, '👍', 'Asha');
    store.getState().toggleReaction(id, '👍', 'Ben');
    store.getState().removeReaction(id, '👍', 'Asha');
    let current = store.getState().nodes[0];
    expect(current.reactions).toEqual({ '👍': 1 });
    expect(current.reactors).toEqual({ '👍': ['Ben'] });

    store.getState().removeReaction(id, '👍', 'Ben');
    current = store.getState().nodes[0];
    expect(current.reactions).toEqual({});
    expect(current.reactors).toEqual({});
  });

  it('updates several connections in one undo step', () => {
    const a = store.getState().addNode({ position: { x: 0, y: 0 }, title: 'A' });
    const b = store.getState().addNode({ position: { x: 300, y: 0 }, title: 'B' });
    const c = store.getState().addNode({ position: { x: 600, y: 0 }, title: 'C' });
    const ab = store.getState().addEdge({ source: a?.id ?? '', target: b?.id ?? '' });
    const bc = store.getState().addEdge({ source: b?.id ?? '', target: c?.id ?? '' });
    store.getState().bulkUpdateEdges([ab?.id ?? '', bc?.id ?? ''], { routing: 'z-shape' });
    expect(store.getState().edges.map((edge) => edge.routing)).toEqual(['z-shape', 'z-shape']);
    store.getState().undo();
    expect(store.getState().edges.map((edge) => edge.routing)).toEqual([null, null]);
  });

  it('adds a node and selects it', () => {
    const node = store.getState().addNode({ position: { x: 10, y: 20 }, title: 'Support' });
    expect(node).not.toBeNull();
    const state = store.getState();
    expect(state.nodes).toHaveLength(1);
    expect(state.nodes[0]).toMatchObject({
      title: 'Support',
      boardId: 'board-1',
      category: 'custom',
    });
    expect(state.selection.nodeIds).toEqual([node?.id]);
  });

  it('edits a node and undoes/redoes the edit', () => {
    const node = store.getState().addNode({ position: { x: 0, y: 0 }, title: 'Before' });
    const nodeId = node?.id as string;

    store.getState().updateNode(nodeId, { title: 'After' });
    expect(store.getState().nodes[0].title).toBe('After');

    store.getState().undo();
    expect(store.getState().nodes[0].title).toBe('Before');

    store.getState().redo();
    expect(store.getState().nodes[0].title).toBe('After');
  });

  it('merges rapid edits with the same history key into one undo step', () => {
    const nodeId = store.getState().addNode({ position: { x: 0, y: 0 }, title: 'A' })?.id as string;
    store.getState().updateNode(nodeId, { title: 'AB' }, 'title');
    store.getState().updateNode(nodeId, { title: 'ABC' }, 'title');

    store.getState().undo();
    expect(store.getState().nodes[0].title).toBe('A');
  });

  it('deletes a node together with its edges, and undo restores both', () => {
    const first = store.getState().addNode({ position: { x: 0, y: 0 }, title: 'First' });
    const second = store.getState().addNode({ position: { x: 100, y: 0 }, title: 'Second' });
    const edge = store
      .getState()
      .addEdge({ source: first?.id as string, target: second?.id as string });
    expect(edge).not.toBeNull();

    store.getState().deleteNodes([first?.id as string]);
    expect(store.getState().nodes).toHaveLength(1);
    expect(store.getState().edges).toHaveLength(0);

    store.getState().undo();
    expect(store.getState().nodes).toHaveLength(2);
    expect(store.getState().edges).toHaveLength(1);
  });

  it('allows one self-loop and refuses duplicate connections', () => {
    const first = store.getState().addNode({ position: { x: 0, y: 0 } })?.id as string;
    const second = store.getState().addNode({ position: { x: 0, y: 0 } })?.id as string;
    expect(store.getState().addEdge({ source: first, target: first })).not.toBeNull();
    expect(store.getState().addEdge({ source: first, target: first })).toBeNull();
    expect(store.getState().addEdge({ source: first, target: second })).not.toBeNull();
    expect(store.getState().addEdge({ source: first, target: second })).toBeNull();
  });

  it('duplicates selected nodes with the edges between them', () => {
    const first = store.getState().addNode({ position: { x: 0, y: 0 }, title: 'A' })?.id as string;
    const second = store.getState().addNode({ position: { x: 0, y: 0 }, title: 'B' })?.id as string;
    store.getState().addEdge({ source: first, target: second, label: 'flows' });

    store.getState().duplicateNodes([first, second], 'Tester');
    const state = store.getState();
    expect(state.nodes).toHaveLength(4);
    expect(state.edges).toHaveLength(2);
    expect(state.nodes[2]).toMatchObject({ title: 'A (copy)', createdBy: 'Tester' });
    expect(state.selection.nodeIds).toHaveLength(2);
  });

  it('deletes the current selection', () => {
    const first = store.getState().addNode({ position: { x: 0, y: 0 } })?.id as string;
    store.getState().addNode({ position: { x: 0, y: 0 } });
    store.getState().setSelection({ nodeIds: [first], edgeIds: [] });
    store.getState().deleteSelection();
    expect(store.getState().nodes).toHaveLength(1);
    expect(store.getState().selection.nodeIds).toEqual([]);
  });

  it('ignores moves that do not change positions', () => {
    const nodeId = store.getState().addNode({ position: { x: 5, y: 5 } })?.id as string;
    const historyBefore = store.getState().past.length;
    store.getState().moveNodes({ [nodeId]: { x: 5, y: 5 } });
    expect(store.getState().past.length).toBe(historyBefore);
    store.getState().moveNodes({ [nodeId]: { x: 50, y: 5 } });
    expect(store.getState().past.length).toBe(historyBefore + 1);
  });

  it('clears history when the board is replaced by a remote change', () => {
    store.getState().addNode({ position: { x: 0, y: 0 } });
    expect(store.getState().past.length).toBeGreaterThan(0);
    store.getState().replaceFromServer(emptyBoard());
    expect(store.getState().past).toEqual([]);
    expect(store.getState().nodes).toEqual([]);
  });

  it('undoes and redoes freehand drawing and erasing', () => {
    const stroke = {
      id: 's1',
      color: '#6366f1',
      width: 4,
      opacity: 0.95,
      highlighter: false,
      points: [
        [0, 0],
        [10, 10],
      ] as Array<[number, number]>,
    };
    store.getState().addStroke(stroke);
    expect(store.getState().freehandStrokes).toHaveLength(1);
    store.getState().removeStroke('s1');
    expect(store.getState().freehandStrokes).toHaveLength(0);
    store.getState().undo();
    expect(store.getState().freehandStrokes).toHaveLength(1);
    store.getState().undo();
    expect(store.getState().freehandStrokes).toHaveLength(0);
    store.getState().redo();
    expect(store.getState().freehandStrokes).toEqual([stroke]);
  });

  it('does not record history for clearing an empty drawing layer', () => {
    store.getState().clearStrokes();
    expect(store.getState().past).toEqual([]);
  });
});
