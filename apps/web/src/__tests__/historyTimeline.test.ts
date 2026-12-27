import type { Board } from '@flowforge/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { createStore, type StoreApi } from 'zustand/vanilla';

import {
  buildHistoryList,
  describeChange,
  jumpHistory,
  type TimelineState,
} from '@/lib/historyTimeline';
import { type GraphState, graphStoreCreator } from '@/store/graphStore';

import { edge, node } from './testFixtures';

function state(id: string, label?: string): TimelineState & { id: string } {
  return { id, nodes: [], edges: [], freehandStrokes: [], ...(label ? { label } : {}) };
}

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

describe('jumpHistory', () => {
  // States A -> B -> C (current) -> D -> E; labels name the change between neighbours.
  const past = [state('A', 'A→B'), state('B', 'B→C')];
  const current = state('C');
  const future = [state('D', 'C→D'), state('E', 'D→E')];

  it('undoes several steps and hands the labels over to the redo side', () => {
    const result = jumpHistory(past, current, future, 0);
    expect(result?.current.id).toBe('A');
    expect(result?.past).toEqual([]);
    expect(result?.future.map((entry) => [entry.id, entry.label])).toEqual([
      ['B', 'A→B'],
      ['C', 'B→C'],
      ['D', 'C→D'],
      ['E', 'D→E'],
    ]);
  });

  it('redoes several steps and hands the labels back', () => {
    const result = jumpHistory(past, current, future, 4);
    expect(result?.current.id).toBe('E');
    expect(result?.future).toEqual([]);
    expect(result?.past.map((entry) => [entry.id, entry.label])).toEqual([
      ['A', 'A→B'],
      ['B', 'B→C'],
      ['C', 'C→D'],
      ['D', 'D→E'],
    ]);
  });

  it('ignores the current position and out-of-range targets', () => {
    expect(jumpHistory(past, current, future, 2)).toBeNull();
    expect(jumpHistory(past, current, future, -1)).toBeNull();
    expect(jumpHistory(past, current, future, 5)).toBeNull();
  });

  it('lists changes newest first with the right jump targets', () => {
    const items = buildHistoryList(past, current, future);
    expect(items).toEqual([
      { target: 4, label: 'D→E', kind: 'redo' },
      { target: 3, label: 'C→D', kind: 'redo' },
      { target: 1, label: 'B→C', kind: 'undo' },
      { target: 0, label: 'A→B', kind: 'undo' },
    ]);
  });
});

describe('describeChange', () => {
  const base = { freehandStrokes: [] };
  const api = node('api', { title: 'API Gateway' });
  const db = node('db', { title: 'Orders DB' });
  const link = edge('e1', 'api', 'db');

  it('describes adds, deletes and connections', () => {
    expect(
      describeChange({ ...base, nodes: [], edges: [] }, { ...base, nodes: [api], edges: [] }),
    ).toBe('Added “API Gateway”');
    expect(
      describeChange(
        { ...base, nodes: [api, db], edges: [link] },
        { ...base, nodes: [db], edges: [] },
      ),
    ).toBe('Deleted “API Gateway”');
    expect(
      describeChange(
        { ...base, nodes: [api, db], edges: [] },
        { ...base, nodes: [api, db], edges: [link] },
      ),
    ).toBe('Connected “API Gateway” → “Orders DB”');
  });

  it('describes moves, renames and line edits', () => {
    const moved = [
      { ...api, position: { x: 50, y: 0 } },
      { ...db, position: { x: 50, y: 90 } },
    ];
    expect(
      describeChange(
        { ...base, nodes: [api, db], edges: [] },
        { ...base, nodes: moved, edges: [] },
      ),
    ).toBe('Moved 2 cards');
    expect(
      describeChange(
        { ...base, nodes: [api], edges: [] },
        { ...base, nodes: [{ ...api, title: 'Edge Gateway' }], edges: [] },
      ),
    ).toBe('Renamed “API Gateway” to “Edge Gateway”');
    expect(
      describeChange(
        { ...base, nodes: [api, db], edges: [link] },
        { ...base, nodes: [api, db], edges: [{ ...link, routing: 'l-shape' }] },
      ),
    ).toBe('Changed line shape of line “API Gateway” → “Orders DB”');
  });
});

describe('graph store jumpToHistory', () => {
  let store: StoreApi<GraphState>;

  beforeEach(() => {
    store = createStore<GraphState>()(graphStoreCreator);
    store.getState().loadBoard(emptyBoard());
  });

  it('jumps back several steps and forward again', () => {
    store.getState().addNode({ position: { x: 0, y: 0 }, title: 'One' });
    store.getState().addNode({ position: { x: 0, y: 0 }, title: 'Two' });
    store.getState().addNode({ position: { x: 0, y: 0 }, title: 'Three' });
    expect(store.getState().past).toHaveLength(3);

    store.getState().jumpToHistory(1);
    expect(store.getState().nodes.map((n) => n.title)).toEqual(['One']);
    expect(store.getState().past).toHaveLength(1);
    expect(store.getState().future).toHaveLength(2);

    store.getState().jumpToHistory(3);
    expect(store.getState().nodes.map((n) => n.title)).toEqual(['One', 'Two', 'Three']);
    expect(store.getState().future).toHaveLength(0);

    // Ordinary undo/redo still interleave with jumps.
    store.getState().undo();
    expect(store.getState().nodes).toHaveLength(2);
    store.getState().redo();
    expect(store.getState().nodes).toHaveLength(3);
  });

  it('keeps an explicit label attached to its change through undo and redo', () => {
    const added = store.getState().addNode({ position: { x: 0, y: 0 }, title: 'One' });
    store.getState().restoreSnapshot([], []);
    expect(store.getState().past.at(-1)?.label).toBe('Restored a saved version');
    store.getState().undo();
    expect(store.getState().nodes[0]?.id).toBe(added?.id);
    expect(store.getState().future[0]?.label).toBe('Restored a saved version');
    store.getState().redo();
    expect(store.getState().past.at(-1)?.label).toBe('Restored a saved version');
  });
});
