import type { Board, BoardVersion, CreateBoardInput } from '@flowforge/shared';
import { describe, expect, it } from 'vitest';
import { createStore, type StoreApi } from 'zustand/vanilla';

import { revertPatch } from '@/lib/findReplace';
import { remapLinkedBoards, resolveNameLinks } from '@/lib/linkedSheets';
import { makeCheckpoint, MAX_VERSIONS, withCheckpoint } from '@/lib/versionCheckpoints';
import { type GraphState, graphStoreCreator } from '@/store/graphStore';

import { edge, node } from './testFixtures';

function board(overrides: Partial<Board> = {}): Board {
  return {
    id: 'board-1',
    name: 'Sheet',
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
    ...overrides,
  };
}

function grouped(): StoreApi<GraphState> {
  const store = createStore<GraphState>()(graphStoreCreator);
  store.getState().loadBoard(
    board({
      nodes: [
        node('a', { groupId: 'g1' }),
        node('b', { groupId: 'g1' }),
        node('c', { groupId: 'g2' }),
        node('d'),
      ],
      edges: [edge('ab', 'a', 'b')],
    }),
  );
  return store;
}

describe('copies get their own groups', () => {
  it('duplicate gives each copied group one fresh id and leaves ungrouped nodes ungrouped', () => {
    const store = grouped();
    store.getState().duplicateNodes(['a', 'b', 'c', 'd'], 'me');
    const copies = store.getState().nodes.filter((n) => !['a', 'b', 'c', 'd'].includes(n.id));
    const byTitle = new Map(copies.map((n) => [n.title, n]));
    const copyA = byTitle.get('a (copy)');
    const copyB = byTitle.get('b (copy)');
    const copyC = byTitle.get('c (copy)');
    expect(copyA?.groupId).toBeTruthy();
    expect(copyA?.groupId).toBe(copyB?.groupId);
    expect(copyA?.groupId).not.toBe('g1');
    expect(copyC?.groupId).not.toBe('g2');
    expect(copyC?.groupId).not.toBe(copyA?.groupId);
    expect(byTitle.get('d (copy)')?.groupId).toBeNull();
  });

  it('paste gives copies fresh groups each time', () => {
    const store = grouped();
    store.getState().setSelection({ nodeIds: ['a', 'b'], edgeIds: [] });
    store.getState().copySelection();
    store.getState().pasteClipboard('me');
    const first = store
      .getState()
      .selection.nodeIds.map((id) => store.getState().nodes.find((n) => n.id === id)?.groupId);
    store.getState().pasteClipboard('me');
    const second = store
      .getState()
      .selection.nodeIds.map((id) => store.getState().nodes.find((n) => n.id === id)?.groupId);
    expect(new Set(first).size).toBe(1);
    expect(first[0]).not.toBe('g1');
    expect(second[0]).not.toBe(first[0]);
  });

  it('ungrouping the copies leaves the originals grouped', () => {
    const store = grouped();
    store.getState().duplicateNodes(['a', 'b'], 'me');
    store.getState().ungroupSelection();
    const originals = store.getState().nodes.filter((n) => n.id === 'a' || n.id === 'b');
    expect(originals.every((n) => n.groupId === 'g1')).toBe(true);
  });
});

describe('drill-down links after import', () => {
  it('re-points links inside one import at the target sheet name', () => {
    const sheets: CreateBoardInput[] = [
      { id: 'old-1', name: 'Context', nodes: [{ id: 'n1', title: 'API', linkedBoardId: 'old-2' }] },
      { id: 'old-2', name: 'Containers', nodes: [] },
    ];
    const remapped = remapLinkedBoards(sheets, ['Context', 'Containers (2)']);
    expect(remapped[0].nodes?.[0].linkedBoardId).toBe('name:Containers (2)');
  });

  it('resolves name links to the new sheet ids, preferring sheets from this import', () => {
    const updates = resolveNameLinks(
      [
        { id: 'new-1', name: 'Context', nodes: [{ id: 'n1', linkedBoardId: 'name:Containers' }] },
        { id: 'new-2', name: 'Containers', nodes: [{ id: 'n2', linkedBoardId: 'name:Missing' }] },
      ],
      [
        { id: 'older', name: 'Containers' },
        { id: 'new-1', name: 'Context' },
        { id: 'new-2', name: 'Containers' },
      ],
    );
    expect(updates).toEqual([{ nodeId: 'n1', linkedBoardId: 'new-2' }]);
  });

  it('leaves id links alone', () => {
    expect(
      resolveNameLinks([{ id: 'x', name: 'A', nodes: [{ id: 'n', linkedBoardId: 'abc' }] }], []),
    ).toEqual([]);
  });
});

describe('find & replace restore helpers', () => {
  it('captures the original values of exactly the patched fields', () => {
    const original = node('a', {
      title: 'Order API',
      description: 'Calls Order DB',
      tags: ['order'],
    });
    expect(revertPatch(original, { title: 'Sales API', tags: ['sales'] })).toEqual({
      title: 'Order API',
      tags: ['order'],
    });
  });

  it('checkpoints go first and the list is capped', () => {
    const many: BoardVersion[] = Array.from({ length: MAX_VERSIONS }, (_, index) =>
      makeCheckpoint(`v${index}`, [], []),
    );
    const next = withCheckpoint(many, makeCheckpoint('Before replacing “x”', [node('a')], []));
    expect(next).toHaveLength(MAX_VERSIONS);
    expect(next[0].name).toBe('Before replacing “x”');
    expect(next[0].nodes).toHaveLength(1);
  });
});
