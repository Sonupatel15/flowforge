import { type CreateBoardInput, CreateBoardInputSchema } from '@flowforge/shared';
import { useSyncExternalStore } from 'react';
import { z } from 'zod';

import type { ArchitectureTemplate } from './systemDesignLibrary';
import { createId } from './utils';

/**
 * Templates made from your own sheets. They live in this browser (in every mode); teams share
 * them by exporting and importing `.flowforge-template.json` files.
 */

export const TEMPLATE_FILE_EXTENSION = '.flowforge-template.json';
export const DEFAULT_TEMPLATE_CATEGORY = 'My templates';

const STORAGE_KEY = 'flowforge:userTemplates';
const CHANGE_EVENT = 'flowforge:user-templates-changed';
const MAX_TEMPLATES = 200;

export const UserTemplateSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().trim().min(1, 'Template name is required').max(120),
  description: z.string().max(1000).default(''),
  category: z.string().trim().max(60).default(DEFAULT_TEMPLATE_CATEGORY),
  createdBy: z.string().max(80).default(''),
  createdAt: z.string(),
  updatedAt: z.string(),
  board: CreateBoardInputSchema,
});
export type UserTemplate = z.infer<typeof UserTemplateSchema>;

export const TemplateFileSchema = z.object({
  format: z.literal('flowforge-template'),
  version: z.literal(1),
  exportedAt: z.string(),
  templates: z.array(UserTemplateSchema).min(1).max(MAX_TEMPLATES),
});
export type TemplateFile = z.infer<typeof TemplateFileSchema>;

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export interface NewTemplateInput {
  name: string;
  description: string;
  category: string;
  createdBy: string;
}

/**
 * What a template keeps from a sheet: the diagram, stories, drawings, custom types and health
 * rules. Review comments and reactions are dropped because they belong to the original sheet.
 */
export function sheetToTemplateBoard(sheet: CreateBoardInput, name: string): CreateBoardInput {
  return {
    ...sheet,
    name,
    comments: [],
    nodes: sheet.nodes?.map((node) => ({ ...node, reactions: {}, reactors: undefined })),
  };
}

export function readUserTemplates(storage: StorageLike): UserTemplate[] {
  let raw: string | null;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch (error) {
    console.warn('Could not read saved templates', error);
    return [];
  }
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    console.warn('Saved templates are unreadable', error);
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  // Skip individual damaged entries instead of losing every template.
  return parsed.flatMap((item) => {
    const result = UserTemplateSchema.safeParse(item);
    return result.success ? [result.data] : [];
  });
}

function writeUserTemplates(storage: StorageLike, templates: UserTemplate[]): void {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(templates));
  } catch (error) {
    const quota = error instanceof DOMException && error.name === 'QuotaExceededError';
    throw new Error(
      quota
        ? 'Browser storage is full. Delete some templates or sheets (large images take the most space).'
        : 'Could not save templates in this browser.',
    );
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }
}

export function addUserTemplate(
  storage: StorageLike,
  input: NewTemplateInput,
  board: CreateBoardInput,
  now: Date,
): UserTemplate {
  const templates = readUserTemplates(storage);
  if (templates.length >= MAX_TEMPLATES) {
    throw new Error(`You can keep up to ${MAX_TEMPLATES} templates. Delete one first.`);
  }
  const timestamp = now.toISOString();
  const template = UserTemplateSchema.parse({
    id: createId(),
    name: input.name,
    description: input.description,
    category: input.category.trim() || DEFAULT_TEMPLATE_CATEGORY,
    createdBy: input.createdBy,
    createdAt: timestamp,
    updatedAt: timestamp,
    board: sheetToTemplateBoard(board, input.name.trim()),
  });
  writeUserTemplates(storage, [template, ...templates]);
  return template;
}

export function renameUserTemplate(
  storage: StorageLike,
  id: string,
  name: string,
  now: Date,
): void {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Template name is required');
  const templates = readUserTemplates(storage).map((template) =>
    template.id === id ? { ...template, name: trimmed, updatedAt: now.toISOString() } : template,
  );
  writeUserTemplates(storage, templates);
}

export function deleteUserTemplate(storage: StorageLike, id: string): void {
  writeUserTemplates(
    storage,
    readUserTemplates(storage).filter((template) => template.id !== id),
  );
}

export function buildTemplateFile(templates: UserTemplate[], now: Date): TemplateFile {
  return { format: 'flowforge-template', version: 1, exportedAt: now.toISOString(), templates };
}

/** Validates a template file; throws an Error with a readable message when it is not one. */
export function parseTemplateFile(text: string): UserTemplate[] {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('The file is not valid JSON.');
  }
  const result = TemplateFileSchema.safeParse(json);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue.path.length > 0 ? ` (at ${issue.path.join('.')})` : '';
    throw new Error(`Not a FlowForge template file: ${issue.message}${where}`);
  }
  return result.data.templates;
}

/**
 * Adds imported templates. A template with the same id replaces the local one (re-importing a
 * colleague's updated file), everything else is added.
 */
export function importUserTemplates(
  storage: StorageLike,
  incoming: UserTemplate[],
): { added: number; updated: number } {
  const existing = readUserTemplates(storage);
  const incomingIds = new Set(incoming.map((template) => template.id));
  const updated = existing.filter((template) => incomingIds.has(template.id)).length;
  const merged = [...incoming, ...existing.filter((template) => !incomingIds.has(template.id))];
  if (merged.length > MAX_TEMPLATES) {
    throw new Error(`You can keep up to ${MAX_TEMPLATES} templates. Delete some first.`);
  }
  writeUserTemplates(storage, merged);
  return { added: incoming.length - updated, updated };
}

/** Lets the existing "create sheet from template" flow use a saved template. */
export function toArchitectureTemplate(template: UserTemplate): ArchitectureTemplate {
  return {
    id: `user:${template.id}`,
    name: template.name,
    description: template.description,
    category: template.category,
    build: () => structuredClone(template.board),
  };
}

/* ---------- React binding ---------- */

function subscribe(onChange: () => void): () => void {
  function handleStorage(event: StorageEvent): void {
    if (event.key === STORAGE_KEY) onChange();
  }
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', handleStorage);
  };
}

let cachedRaw: string | null = null;
let cachedTemplates: UserTemplate[] = [];

function snapshot(): UserTemplate[] {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return cachedTemplates;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedTemplates = readUserTemplates(window.localStorage);
  }
  return cachedTemplates;
}

export function useUserTemplates(): UserTemplate[] {
  return useSyncExternalStore(subscribe, snapshot);
}
