import { BoardExportSchema, CreateBoardInputSchema, WorkbookExportSchema } from '@flowforge/shared';
import type { ZodTypeAny } from 'zod';

/**
 * Builds flowforge.schema.json (JSON Schema draft 2020-12) directly from the zod schemas the
 * importer validates with, so editors and AI agents check files against the exact same rules.
 * Only the zod constructs used by the import schemas are supported; anything else throws so a
 * schema change can never silently produce an incomplete JSON Schema.
 */

export const IMPORT_JSON_SCHEMA_FILE_NAME = 'flowforge.schema.json';
export const IMPORT_JSON_SCHEMA_ID = 'https://flowforge.app/flowforge.schema.json';

type JsonSchema = Record<string, unknown>;

interface ZodCheck {
  kind: string;
  value?: number;
  inclusive?: boolean;
  regex?: RegExp;
}

interface ZodDefLike {
  typeName: string;
  checks?: ZodCheck[];
  innerType?: ZodTypeAny;
  type?: ZodTypeAny;
  minLength?: { value: number } | null;
  maxLength?: { value: number } | null;
  values?: readonly string[];
  value?: unknown;
  valueType?: ZodTypeAny;
  items?: ZodTypeAny[];
  shape?: () => Record<string, ZodTypeAny>;
  defaultValue?: () => unknown;
  description?: string;
}

function defOf(schema: ZodTypeAny): ZodDefLike {
  return schema._def as ZodDefLike;
}

function isOptionalProperty(schema: ZodTypeAny): boolean {
  const typeName = defOf(schema).typeName;
  return typeName === 'ZodOptional' || typeName === 'ZodDefault';
}

function stringSchema(def: ZodDefLike): JsonSchema {
  const result: JsonSchema = { type: 'string' };
  for (const check of def.checks ?? []) {
    if (check.kind === 'min') result.minLength = check.value;
    else if (check.kind === 'max') result.maxLength = check.value;
    else if (check.kind === 'regex' && check.regex) result.pattern = check.regex.source;
    else if (check.kind !== 'trim') throw new Error(`Unsupported string check "${check.kind}"`);
  }
  return result;
}

function numberSchema(def: ZodDefLike): JsonSchema {
  const result: JsonSchema = { type: 'number' };
  for (const check of def.checks ?? []) {
    if (check.kind === 'int') result.type = 'integer';
    else if (check.kind === 'min') {
      result[check.inclusive === false ? 'exclusiveMinimum' : 'minimum'] = check.value;
    } else if (check.kind === 'max') {
      result[check.inclusive === false ? 'exclusiveMaximum' : 'maximum'] = check.value;
    } else if (check.kind !== 'finite') throw new Error(`Unsupported number check "${check.kind}"`);
  }
  return result;
}

function convert(schema: ZodTypeAny, refs: Map<ZodTypeAny, string>): JsonSchema {
  const ref = refs.get(schema);
  if (ref) {
    return { $ref: `#/$defs/${ref}` };
  }
  const def = defOf(schema);
  switch (def.typeName) {
    case 'ZodString':
      return stringSchema(def);
    case 'ZodNumber':
      return numberSchema(def);
    case 'ZodBoolean':
      return { type: 'boolean' };
    case 'ZodLiteral':
      return { const: def.value };
    case 'ZodEnum':
      return { type: 'string', enum: [...(def.values ?? [])] };
    case 'ZodOptional':
      return convert(def.innerType as ZodTypeAny, refs);
    case 'ZodDefault':
      return { ...convert(def.innerType as ZodTypeAny, refs), default: def.defaultValue?.() };
    case 'ZodNullable':
      return { anyOf: [convert(def.innerType as ZodTypeAny, refs), { type: 'null' }] };
    case 'ZodArray': {
      const result: JsonSchema = { type: 'array', items: convert(def.type as ZodTypeAny, refs) };
      if (def.minLength) result.minItems = def.minLength.value;
      if (def.maxLength) result.maxItems = def.maxLength.value;
      return result;
    }
    case 'ZodTuple': {
      const items = (def.items ?? []).map((item) => convert(item, refs));
      return { type: 'array', prefixItems: items, minItems: items.length, maxItems: items.length };
    }
    case 'ZodRecord':
      return { type: 'object', additionalProperties: convert(def.valueType as ZodTypeAny, refs) };
    case 'ZodObject': {
      const shape = def.shape?.() ?? {};
      const properties: Record<string, JsonSchema> = {};
      const required: string[] = [];
      for (const [key, value] of Object.entries(shape)) {
        properties[key] = convert(value, refs);
        if (!isOptionalProperty(value)) {
          required.push(key);
        }
      }
      return { type: 'object', properties, ...(required.length > 0 ? { required } : {}) };
    }
    default:
      throw new Error(`Unsupported zod type "${def.typeName}" in import schema`);
  }
}

export function buildImportJsonSchema(): JsonSchema {
  const refs = new Map<ZodTypeAny, string>([[CreateBoardInputSchema, 'sheet']]);
  const sheet = convert(CreateBoardInputSchema, new Map());
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: IMPORT_JSON_SCHEMA_ID,
    title: 'FlowForge import file',
    description:
      'A FlowForge multi-sheet workbook (.flowforge-workbook.json), a single sheet export (.flowforge.json), or a bare sheet object. Ids are local references: FlowForge regenerates them on import. Every edge source/target, story step target and comment target must reference an id in the same sheet.',
    anyOf: [
      { title: 'Workbook (.flowforge-workbook.json)', ...convert(WorkbookExportSchema, refs) },
      { title: 'Single sheet (.flowforge.json)', ...convert(BoardExportSchema, refs) },
      { title: 'Bare sheet object', $ref: '#/$defs/sheet' },
    ],
    $defs: { sheet },
  };
}
