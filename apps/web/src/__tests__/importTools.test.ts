import { EDGE_TYPES, NODE_CATEGORIES, NODE_SHAPES } from '@flowforge/shared';
import { describe, expect, it } from 'vitest';

import { buildAgentExampleWorkbook } from '@/lib/agentInstructions';
import {
  extractJsonText,
  findDanglingReferences,
  formatDanglingReferences,
  hasDanglingReferences,
  parseImportFile,
} from '@/lib/boardFile';
import { buildImportJsonSchema } from '@/lib/importJsonSchema';

type Schema = Record<string, unknown>;

/** Minimal JSON Schema checker covering exactly the keywords buildImportJsonSchema emits. */
function validate(value: unknown, schema: Schema, root: Schema): boolean {
  if (typeof schema.$ref === 'string') {
    const name = schema.$ref.replace('#/$defs/', '');
    const defs = root.$defs as Record<string, Schema>;
    return validate(value, { ...schema, $ref: undefined, ...defs[name] }, root);
  }
  if (
    Array.isArray(schema.anyOf) &&
    !(schema.anyOf as Schema[]).some((s) => validate(value, s, root))
  ) {
    return false;
  }
  if ('const' in schema && value !== schema.const) return false;
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) return false;
  switch (schema.type) {
    case 'string':
      if (typeof value !== 'string') return false;
      if (typeof schema.minLength === 'number' && value.length < schema.minLength) return false;
      if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) return false;
      if (typeof schema.pattern === 'string' && !new RegExp(schema.pattern).test(value))
        return false;
      break;
    case 'integer':
    case 'number':
      if (typeof value !== 'number') return false;
      if (schema.type === 'integer' && !Number.isInteger(value)) return false;
      if (typeof schema.minimum === 'number' && value < schema.minimum) return false;
      if (typeof schema.maximum === 'number' && value > schema.maximum) return false;
      break;
    case 'boolean':
      if (typeof value !== 'boolean') return false;
      break;
    case 'null':
      if (value !== null) return false;
      break;
    case 'array': {
      if (!Array.isArray(value)) return false;
      if (typeof schema.minItems === 'number' && value.length < schema.minItems) return false;
      if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) return false;
      if (Array.isArray(schema.prefixItems)) {
        const items = schema.prefixItems as Schema[];
        if (!items.every((s, i) => validate(value[i], s, root))) return false;
      } else if (schema.items && !value.every((v) => validate(v, schema.items as Schema, root))) {
        return false;
      }
      break;
    }
    case 'object': {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
      const record = value as Record<string, unknown>;
      for (const key of (schema.required as string[] | undefined) ?? []) {
        if (!(key in record)) return false;
      }
      const props = (schema.properties as Record<string, Schema> | undefined) ?? {};
      for (const [key, sub] of Object.entries(props)) {
        if (key in record && record[key] !== undefined && !validate(record[key], sub, root)) {
          return false;
        }
      }
      if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
        for (const v of Object.values(record)) {
          if (!validate(v, schema.additionalProperties as Schema, root)) return false;
        }
      }
      break;
    }
    default:
      break;
  }
  return true;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

describe('extractJsonText', () => {
  it('extracts the fenced JSON block from an agent reply', () => {
    const reply = 'Here is your file:\n\n```json\n{ "a": 1 }\n```\n\nEnjoy!';
    expect(extractJsonText(reply)).toBe('{ "a": 1 }');
  });

  it('falls back to the outermost braces when there is no fence', () => {
    expect(extractJsonText('Sure! {"a": {"b": 2}} done')).toBe('{"a": {"b": 2}}');
  });

  it('keeps raw JSON unchanged', () => {
    const raw = JSON.stringify(buildAgentExampleWorkbook());
    expect(parseImportFile(extractJsonText(raw))).toHaveLength(2);
  });

  it('throws when no JSON object is present', () => {
    expect(() => extractJsonText('no json here')).toThrow(/No JSON object/);
  });
});

describe('findDanglingReferences', () => {
  it('reports nothing for the agent example', () => {
    for (const sheet of buildAgentExampleWorkbook().boards) {
      expect(hasDanglingReferences(findDanglingReferences(sheet))).toBe(false);
    }
  });

  it('reports dropped connections and the story steps / comments that depended on them', () => {
    const report = findDanglingReferences({
      name: 'Broken',
      nodes: [{ id: 'a', title: 'API' }],
      edges: [
        { id: 'e1', source: 'a', target: 'ghost', label: 'calls' },
        { source: 'missing', target: 'a' },
      ],
      stories: [
        {
          id: 's',
          name: 'Tour',
          steps: [
            { id: '1', targetType: 'node', targetId: 'a', title: 'ok', caption: '' },
            { id: '2', targetType: 'edge', targetId: 'e1', title: 'gone', caption: '' },
          ],
        },
      ],
      comments: [
        {
          id: 'c',
          targetType: 'node',
          targetId: 'nope',
          author: 'x',
          text: 'hello',
          resolved: false,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    });
    expect(report.droppedEdges).toHaveLength(2);
    expect(report.droppedEdges[0]).toContain('“calls” (API → ghost)');
    expect(report.brokenStorySteps).toEqual(['“Tour” step 2 (gone): missing edge “e1”']);
    expect(report.orphanedComments).toHaveLength(1);

    const text = formatDanglingReferences([report], 3);
    expect(text.split('\n')).toHaveLength(4);
    expect(text).toContain('…and 1 more');
  });
});

describe('flowforge.schema.json', () => {
  const schema = buildImportJsonSchema();

  it('mirrors the importer enums', () => {
    const sheet = (schema.$defs as Record<string, Schema>).sheet;
    const node = ((sheet.properties as Record<string, Schema>).nodes.items as Schema)
      .properties as Record<string, Schema>;
    expect(node.category.enum).toEqual([...NODE_CATEGORIES]);
    expect(node.shape.enum).toEqual([...NODE_SHAPES]);
    const edge = ((sheet.properties as Record<string, Schema>).edges.items as Schema)
      .properties as Record<string, Schema>;
    expect(edge.type.enum).toEqual([...EDGE_TYPES]);
    expect(sheet.required).toEqual(['name']);
  });

  it('accepts the same files the importer accepts', () => {
    const workbook = buildAgentExampleWorkbook();
    expect(validate(clone(workbook), schema, schema)).toBe(true);
    expect(
      validate(
        { format: 'flowforge-board', version: 1, exportedAt: 'x', board: workbook.boards[0] },
        schema,
        schema,
      ),
    ).toBe(true);
    expect(validate(clone(workbook.boards[1]), schema, schema)).toBe(true);
  });

  it('rejects files the importer rejects', () => {
    const cases: Array<(w: ReturnType<typeof buildAgentExampleWorkbook>) => void> = [
      (w) => {
        (w.boards[0].nodes ?? [])[0].category = 'planet' as never;
      },
      (w) => {
        (w.boards[0].nodes ?? [])[0].color = 'red';
      },
      (w) => {
        (w.boards[1].nodes ?? [])[0].inputs = [''];
      },
      (w) => {
        (w.boards[0].nodes ?? [])[0].opacity = 50.5;
      },
      (w) => {
        delete (w.boards[0] as { name?: string }).name;
      },
    ];
    for (const mutate of cases) {
      const workbook = clone(buildAgentExampleWorkbook());
      mutate(workbook);
      expect(validate(workbook, schema, schema)).toBe(false);
      expect(() => parseImportFile(JSON.stringify(workbook))).toThrow();
    }
  });
});
