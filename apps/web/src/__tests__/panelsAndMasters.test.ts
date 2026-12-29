import type { Board, RoleNode } from '@flowforge/shared';
import { describe, expect, it } from 'vitest';
import { createStore } from 'zustand/vanilla';

import { subscribeMasterSync } from '@/hooks/useMasterSync';
import {
  buildLayerRows,
  computeZReorder,
  idRange,
  layerDescendantIds,
  matchesLayerFilter,
  MAX_Z_INDEX,
  MIN_Z_INDEX,
  stackingOrder,
} from '@/lib/layers';
import {
  changedMasterIds,
  deletedMasterIds,
  detachPatches,
  instancePatches,
  MASTER_SYNC_FIELDS,
  masterPatch,
  resolveMasterId,
} from '@/lib/masters';
import {
  buildQuickInsertItems,
  fuzzyScore,
  QUICK_INSERT_RECENT_KEY,
  rankQuickInsertItems,
  readRecentInsertIds,
  rememberInsertId,
} from '@/lib/quickInsert';
import { type GraphState, graphStoreCreator } from '@/store/graphStore';

import { lane, node } from './testFixtures';

/** Applies z patches and returns ids back to front, as the canvas would stack them. */
function stackAfter(nodes: RoleNode[], patches: Record<string, number> | null): string[] {
  expect(patches).not.toBeNull();
  const patched = nodes.map((item) =>
    patches && patches[item.id] !== undefined ? { ...item, zIndex: patches[item.id] } : item,
  );
  return stackingOrder(patched).map((item) => item.id);
}

describe('layers', () => {
  it('orders by zIndex, then sheet order (later in front)', () => {
    const nodes = [node('a'), node('b', { zIndex: -5 }), node('c')];
    expect(stackingOrder(nodes).map((item) => item.id)).toEqual(['b', 'a', 'c']);
  });

  it('lists rows front first with container members indented under their innermost container', () => {
    const outer = node('outer', {
      shape: 'frame',
      position: { x: 0, y: 0 },
      width: 800,
      height: 600,
      zIndex: -10,
    });
    const inner = node('inner', {
      shape: 'frame',
      position: { x: 20, y: 20 },
      width: 400,
      height: 300,
      zIndex: -10,
    });
    const card = node('card', { position: { x: 40, y: 60 } });
    const loose = node('loose', { position: { x: 2000, y: 0 }, zIndex: 5 });
    const rows = buildLayerRows([outer, inner, card, loose]);
    expect(rows.map((row) => [row.node.id, row.depth, row.parentId])).toEqual([
      ['loose', 0, null],
      ['outer', 0, null],
      ['inner', 1, 'outer'],
      ['card', 2, 'inner'],
    ]);
    expect(rows.find((row) => row.node.id === 'outer')?.hasChildren).toBe(true);
    expect(layerDescendantIds(rows, 'outer')).toEqual(['inner', 'card']);
  });

  it('places lane members under the lane', () => {
    const rows = buildLayerRows([lane('l', 0, 0), node('n', { position: { x: 100, y: 50 } })]);
    expect(rows.map((row) => [row.node.id, row.parentId])).toEqual([
      ['l', null],
      ['n', 'l'],
    ]);
  });

  it('moves an item in front of a target, bumping tied items only as needed', () => {
    const nodes = [node('a'), node('b'), node('c'), node('d')];
    const patches = computeZReorder(nodes, ['a'], 'c', 'above');
    expect(stackAfter(nodes, patches)).toEqual(['b', 'c', 'a', 'd']);
    // b and c keep their values.
    expect(patches).not.toHaveProperty('b');
    expect(patches).not.toHaveProperty('c');
  });

  it('moves an item behind a target and to the very back', () => {
    const nodes = [node('a'), node('b'), node('c', { zIndex: 3 })];
    expect(stackAfter(nodes, computeZReorder(nodes, ['c'], 'b', 'below'))).toEqual(['a', 'c', 'b']);
    const toBack = computeZReorder(nodes, ['c'], 'a', 'below');
    expect(stackAfter(nodes, toBack)).toEqual(['c', 'a', 'b']);
    expect(toBack).toEqual({ c: -1 });
  });

  it('moves several items together, keeping their order', () => {
    const nodes = [node('a'), node('b'), node('c'), node('d')];
    expect(stackAfter(nodes, computeZReorder(nodes, ['d', 'a'], 'b', 'below'))).toEqual([
      'a',
      'd',
      'b',
      'c',
    ]);
  });

  it('keeps zIndex inside the schema range', () => {
    const nodes = [
      node('a', { zIndex: MAX_Z_INDEX }),
      node('b', { zIndex: MAX_Z_INDEX }),
      node('c', { zIndex: MIN_Z_INDEX }),
    ];
    const patches = computeZReorder(nodes, ['c'], 'b', 'above');
    expect(stackAfter(nodes, patches)).toEqual(['a', 'b', 'c']);
    for (const value of Object.values(patches ?? {})) {
      expect(value).toBeGreaterThanOrEqual(MIN_Z_INDEX);
      expect(value).toBeLessThanOrEqual(MAX_Z_INDEX);
    }
  });

  it('refuses a reorder that would change a locked item', () => {
    const nodes = [node('a'), node('b'), node('c', { locked: true })];
    // c shares a's value and sits in front, so it would have to be bumped above a.
    expect(computeZReorder(nodes, ['a'], 'b', 'above')).toBeNull();
    // Locked items are never moved themselves.
    expect(computeZReorder(nodes, ['c'], 'a', 'below')).toEqual({});
  });

  it('ignores drops onto a moved item', () => {
    expect(computeZReorder([node('a'), node('b')], ['a'], 'a', 'above')).toEqual({});
  });

  it('filters by text and hidden state and selects ranges', () => {
    const hidden = node('h', { title: 'Payments API', hidden: true });
    expect(matchesLayerFilter(hidden, 'pay', false)).toBe(true);
    expect(matchesLayerFilter(hidden, 'orders', false)).toBe(false);
    expect(matchesLayerFilter(node('v', { title: 'Payments' }), '', true)).toBe(false);
    expect(idRange(['a', 'b', 'c', 'd'], 'c', 'a')).toEqual(['a', 'b', 'c']);
    expect(idRange(['a', 'b'], 'x', 'b')).toEqual(['b']);
  });
});

describe('masters', () => {
  const master = node('m', { title: 'Service', color: '#ff0000', tags: ['api'], width: 220 });
  const instance = node('i', {
    title: 'Service',
    color: '#ff0000',
    tags: ['api'],
    width: 220,
    masterId: 'm',
    position: { x: 500, y: 0 },
  });

  it('never syncs identity, placement or lock state', () => {
    for (const field of ['id', 'position', 'masterId', 'locked', 'zIndex'] as const) {
      expect(MASTER_SYNC_FIELDS as readonly string[]).not.toContain(field);
    }
  });

  it('patches only the synced fields that differ', () => {
    const edited = { ...master, color: '#00ff00', tags: ['api', 'core'], position: { x: 9, y: 9 } };
    expect(masterPatch(edited, instance)).toEqual({ color: '#00ff00', tags: ['api', 'core'] });
    expect(masterPatch(master, instance)).toEqual({});
  });

  it('finds changed and deleted masters', () => {
    const edited = { ...master, title: 'Renamed' };
    const moved = { ...master, position: { x: 50, y: 50 } };
    expect(changedMasterIds([master, instance], [edited, instance])).toEqual(['m']);
    expect(changedMasterIds([master, instance], [moved, instance])).toEqual([]);
    expect(deletedMasterIds([master, instance], [instance])).toEqual(['m']);
    expect(deletedMasterIds([], [instance])).toEqual([]);
  });

  it('builds instance patches, skipping locked instances', () => {
    const edited = { ...master, title: 'Renamed' };
    const locked = { ...instance, id: 'locked', locked: true };
    expect(instancePatches([edited, instance, locked], ['m'])).toEqual({
      i: { title: 'Renamed' },
    });
    expect(detachPatches([instance, locked], ['m'])).toEqual({ i: { masterId: null } });
  });

  it('resolves an instance to its master so links never chain', () => {
    expect(resolveMasterId([master, instance], 'i')).toBe('m');
    expect(resolveMasterId([master, instance], 'm')).toBe('m');
    expect(resolveMasterId([instance], 'i')).toBe('i');
  });
});

describe('master sync subscription', () => {
  function setup(nodes: RoleNode[]) {
    const store = createStore<GraphState>()(graphStoreCreator);
    store.getState().loadBoard({
      id: 'b1',
      name: 'Sheet',
      description: '',
      stories: [],
      nodes,
      edges: [],
    } as unknown as Board);
    const unsubscribe = subscribeMasterSync(store);
    return { store, unsubscribe };
  }
  const find = (state: GraphState, id: string): RoleNode | undefined =>
    state.nodes.find((item) => item.id === id);

  it('mirrors master edits onto instances in the same undo step', () => {
    const { store, unsubscribe } = setup([
      node('m', { color: '#111111' }),
      node('i', { color: '#111111', masterId: 'm', position: { x: 400, y: 0 } }),
      node('l', { color: '#111111', masterId: 'm', locked: true }),
    ]);
    store.getState().updateNode('m', { color: '#222222', position: { x: 10, y: 10 } });
    let state = store.getState();
    expect(find(state, 'i')?.color).toBe('#222222');
    expect(find(state, 'i')?.position).toEqual({ x: 400, y: 0 });
    expect(find(state, 'l')?.color).toBe('#111111');
    expect(state.past).toHaveLength(1);

    state.undo();
    state = store.getState();
    expect(find(state, 'm')?.color).toBe('#111111');
    expect(find(state, 'i')?.color).toBe('#111111');

    state.redo();
    expect(find(store.getState(), 'i')?.color).toBe('#222222');
    unsubscribe();
  });

  it('unlinks instances when their master is deleted, and undo relinks them', () => {
    const { store, unsubscribe } = setup([node('m'), node('i', { masterId: 'm' })]);
    store.getState().deleteNodes(['m']);
    expect(find(store.getState(), 'i')?.masterId).toBeNull();
    store.getState().undo();
    expect(find(store.getState(), 'i')?.masterId).toBe('m');
    unsubscribe();
  });

  it('leaves instance edits alone', () => {
    const { store, unsubscribe } = setup([node('m'), node('i', { masterId: 'm' })]);
    store.getState().updateNode('i', { color: '#abcdef' });
    expect(find(store.getState(), 'i')?.color).toBe('#abcdef');
    expect(find(store.getState(), 'm')?.color).toBeNull();
    unsubscribe();
  });
});

describe('quick insert', () => {
  const templates = [{ id: 't1', name: 'Payments flow', category: 'My templates' }];
  const items = buildQuickInsertItems(templates);

  it('offers the basic shapes first, then components and templates', () => {
    const shapes = items
      .filter((item) => item.group === 'Shape')
      .map((item) => (item.kind === 'stencil' ? item.stencil.shape : ''));
    expect(shapes).toEqual([
      'card',
      'rectangle',
      'circle',
      'diamond',
      'hexagon',
      'cylinder',
      'pill',
      'sticky',
      'text',
      'frame',
      'table',
      'code',
    ]);
    expect(items.some((item) => item.group === 'Component')).toBe(true);
    expect(items[items.length - 1]).toMatchObject({ kind: 'template', templateId: 't1' });
    expect(new Set(items.map((item) => item.id)).size).toBe(items.length);
  });

  it('scores prefix and word-start matches above scattered ones', () => {
    expect(fuzzyScore('red', 'Redis Cache')).toBeGreaterThan(
      fuzzyScore('red', 'Shared drive') ?? 0,
    );
    expect(fuzzyScore('rdc', 'Redis Cache')).not.toBeNull();
    expect(fuzzyScore('xyz', 'Redis Cache')).toBeNull();
    expect(fuzzyScore('', 'anything')).toBe(0);
  });

  it('ranks matches by score and puts recent items first', () => {
    const ranked = rankQuickInsertItems(items, 'hexagon');
    expect(ranked[0].id).toBe('shape:hexagon');
    const recent = ['template:t1', 'shape:frame'];
    expect(
      rankQuickInsertItems(items, '', recent)
        .slice(0, 2)
        .map((item) => item.id),
    ).toEqual(recent);
    expect(rankQuickInsertItems(items, 'zzzzqqq')).toEqual([]);
  });

  it('remembers recent items, most recent first, and survives bad data', () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
    };
    rememberInsertId(storage, 'a');
    rememberInsertId(storage, 'b');
    expect(rememberInsertId(storage, 'a')).toEqual(['a', 'b']);
    data.set(QUICK_INSERT_RECENT_KEY, '{not json');
    expect(readRecentInsertIds(storage)).toEqual([]);
  });
});
