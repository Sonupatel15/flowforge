import type { CreateBoardInput } from '@flowforge/shared';
import { describe, expect, it } from 'vitest';

import {
  addUserTemplate,
  buildTemplateFile,
  deleteUserTemplate,
  importUserTemplates,
  parseTemplateFile,
  readUserTemplates,
  renameUserTemplate,
  toArchitectureTemplate,
} from '@/lib/userTemplates';

function memoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
}

const NOW = new Date('2026-05-01T09:00:00.000Z');
const sheet: CreateBoardInput = {
  name: 'Checkout flow',
  description: 'How orders are paid',
  comments: [
    { id: 'c1', targetType: 'board', targetId: null, author: 'A', text: 'hi' },
  ] as CreateBoardInput['comments'],
  nodes: [
    {
      id: 'n1',
      title: 'Payments',
      reactions: { '👍': 2 },
      reactors: { '👍': ['A', 'B'] },
    } as NonNullable<CreateBoardInput['nodes']>[number],
  ],
  edges: [],
};

const input = { name: 'Checkout', description: 'Reusable', category: '', createdBy: 'Asha' };

describe('user templates', () => {
  it('saves a sheet without comments or reactions and with a default category', () => {
    const storage = memoryStorage();
    const template = addUserTemplate(storage, input, sheet, NOW);
    expect(template).toMatchObject({
      name: 'Checkout',
      category: 'My templates',
      createdBy: 'Asha',
    });
    expect(template.board.name).toBe('Checkout');
    expect(template.board.comments).toEqual([]);
    expect(template.board.nodes?.[0].reactions).toEqual({});
    expect(template.board.nodes?.[0].reactors).toBeUndefined();
    expect(readUserTemplates(storage)).toHaveLength(1);
  });

  it('renames and deletes', () => {
    const storage = memoryStorage();
    const template = addUserTemplate(storage, input, sheet, NOW);
    renameUserTemplate(storage, template.id, '  Checkout v2 ', new Date('2026-05-02T00:00:00Z'));
    expect(readUserTemplates(storage)[0]).toMatchObject({ name: 'Checkout v2' });
    expect(() => renameUserTemplate(storage, template.id, '  ', NOW)).toThrow(/required/);
    deleteUserTemplate(storage, template.id);
    expect(readUserTemplates(storage)).toEqual([]);
  });

  it('exports and imports a template file, replacing templates with the same id', () => {
    const mine = memoryStorage();
    const template = addUserTemplate(mine, input, sheet, NOW);
    const file = JSON.stringify(buildTemplateFile([template], NOW));

    const teammate = memoryStorage();
    expect(importUserTemplates(teammate, parseTemplateFile(file))).toEqual({
      added: 1,
      updated: 0,
    });
    expect(importUserTemplates(teammate, parseTemplateFile(file))).toEqual({
      added: 0,
      updated: 1,
    });
    expect(readUserTemplates(teammate)).toHaveLength(1);
    expect(readUserTemplates(teammate)[0].board.nodes?.[0].title).toBe('Payments');
  });

  it('rejects files that are not template files', () => {
    expect(() => parseTemplateFile('not json')).toThrow(/not valid JSON/);
    expect(() => parseTemplateFile(JSON.stringify({ format: 'flowforge-board' }))).toThrow(
      /Not a FlowForge template file/,
    );
    expect(() =>
      parseTemplateFile(
        JSON.stringify({
          format: 'flowforge-template',
          version: 1,
          exportedAt: '',
          templates: [{}],
        }),
      ),
    ).toThrow(/templates\.0/);
  });

  it('skips damaged stored entries instead of losing all templates', () => {
    const storage = memoryStorage();
    const template = addUserTemplate(storage, input, sheet, NOW);
    storage.setItem('flowforge:userTemplates', JSON.stringify([{ id: 'broken' }, template]));
    expect(readUserTemplates(storage).map((item) => item.id)).toEqual([template.id]);
  });

  it('builds an independent copy for the create-from-template flow', () => {
    const storage = memoryStorage();
    const template = addUserTemplate(storage, input, sheet, NOW);
    const gallery = toArchitectureTemplate(template);
    const built = gallery.build();
    built.name = 'changed';
    expect(gallery.build().name).toBe('Checkout');
    expect(gallery.id).toBe(`user:${template.id}`);
  });
});
