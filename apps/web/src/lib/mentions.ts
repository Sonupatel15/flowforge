import type { BoardComment, ConnectionEdge, RoleNode } from '@flowforge/shared';

export interface MentionSegment {
  kind: 'text' | 'mention';
  /** The exact text, including the leading `@` for mentions. */
  value: string;
  /** The mentioned name (a known name's own spelling when it matched one). */
  name?: string;
}

export interface MentionQuery {
  /** Index of the `@` that starts the mention being typed. */
  start: number;
  query: string;
}

/** Default author labels that do not identify a person. */
const PLACEHOLDER_NAMES = new Set(['reviewer', 'anonymous']);
const MAX_QUERY_LENGTH = 40;
const WORD_CHAR = /[\p{L}\p{N}_]/u;
const FALLBACK_TOKEN = /^[\p{L}\p{N}_][\p{L}\p{N}_.-]*/u;

function isBoundary(char: string | undefined): boolean {
  return char === undefined || !WORD_CHAR.test(char);
}

function normalize(name: string): string {
  return name.trim().toLowerCase();
}

/** Longest names first, so "@Ada Lovelace" wins over "@Ada". */
function byLengthDesc(names: readonly string[]): string[] {
  return [...names].filter((name) => name.trim()).sort((a, b) => b.length - a.length);
}

function matchMentionAt(
  text: string,
  at: number,
  sortedNames: readonly string[],
): { length: number; name: string } | null {
  const rest = text.slice(at + 1);
  const lowerRest = rest.toLowerCase();
  for (const name of sortedNames) {
    const trimmed = name.trim();
    if (lowerRest.startsWith(trimmed.toLowerCase()) && isBoundary(rest[trimmed.length])) {
      return { length: trimmed.length + 1, name: trimmed };
    }
  }
  const token = FALLBACK_TOKEN.exec(rest)?.[0].replace(/[.-]+$/, '');
  if (!token) {
    return null;
  }
  return { length: token.length + 1, name: token };
}

/** Splits comment text into plain text and `@name` mentions (known names may contain spaces). */
export function splitMentions(text: string, knownNames: readonly string[]): MentionSegment[] {
  const sortedNames = byLengthDesc(knownNames);
  const segments: MentionSegment[] = [];
  let buffer = '';
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    const match =
      char === '@' && isBoundary(text[index - 1]) ? matchMentionAt(text, index, sortedNames) : null;
    if (!match) {
      buffer += char;
      index += 1;
      continue;
    }
    if (buffer) {
      segments.push({ kind: 'text', value: buffer });
      buffer = '';
    }
    segments.push({
      kind: 'mention',
      value: text.slice(index, index + match.length),
      name: match.name,
    });
    index += match.length;
  }
  if (buffer) {
    segments.push({ kind: 'text', value: buffer });
  }
  return segments;
}

/** Unique names mentioned in `text`, compared case-insensitively. */
export function extractMentions(text: string, knownNames: readonly string[]): string[] {
  const seen = new Map<string, string>();
  for (const segment of splitMentions(text, knownNames)) {
    if (segment.kind === 'mention' && segment.name && !seen.has(normalize(segment.name))) {
      seen.set(normalize(segment.name), segment.name);
    }
  }
  return [...seen.values()];
}

export function mentionsName(text: string, name: string, knownNames: readonly string[]): boolean {
  const target = normalize(name);
  if (!target) {
    return false;
  }
  return extractMentions(text, [...knownNames, name]).some(
    (mentioned) => normalize(mentioned) === target,
  );
}

/** Everyone who has left a trace on the board: comment authors, creators, reactors and you. */
export function collectKnownNames(input: {
  comments: readonly BoardComment[];
  nodes: readonly RoleNode[];
  edges: readonly ConnectionEdge[];
  currentUser?: string;
}): string[] {
  const names = new Map<string, string>();
  function add(name: string | undefined | null): void {
    const trimmed = name?.trim();
    if (!trimmed || PLACEHOLDER_NAMES.has(trimmed.toLowerCase())) {
      return;
    }
    if (!names.has(trimmed.toLowerCase())) {
      names.set(trimmed.toLowerCase(), trimmed);
    }
  }
  add(input.currentUser);
  input.comments.forEach((comment) => add(comment.author));
  for (const node of input.nodes) {
    add(node.createdBy);
    Object.values(node.reactors ?? {}).forEach((reactors) => reactors.forEach(add));
  }
  input.edges.forEach((edge) => add(edge.createdBy));
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}

/** The `@query` the caret is in, if the user is typing a mention. */
export function activeMentionQuery(text: string, caret: number): MentionQuery | null {
  const lowerBound = Math.max(0, caret - MAX_QUERY_LENGTH - 1);
  for (let index = caret - 1; index >= lowerBound; index -= 1) {
    const char = text[index];
    if (char === '\n') {
      return null;
    }
    if (char === '@') {
      return isBoundary(text[index - 1])
        ? { start: index, query: text.slice(index + 1, caret) }
        : null;
    }
  }
  return null;
}

/** Names starting with the query first, then names with a word starting with it. */
export function suggestMentionNames(names: readonly string[], query: string, limit = 6): string[] {
  const needle = normalize(query);
  if (!needle) {
    return names.slice(0, limit);
  }
  const prefix = names.filter((name) => name.toLowerCase().startsWith(needle));
  const wordStart = names.filter(
    (name) =>
      !prefix.includes(name) &&
      name
        .toLowerCase()
        .split(/\s+/)
        .some((word) => word.startsWith(needle)),
  );
  return [...prefix, ...wordStart].slice(0, limit);
}

/** Replaces the typed `@query` with the chosen name and returns the new text and caret. */
export function applyMention(
  text: string,
  mention: MentionQuery,
  caret: number,
  name: string,
): { text: string; caret: number } {
  const before = `${text.slice(0, mention.start)}@${name} `;
  const after = text.slice(caret).replace(/^ /, '');
  return { text: before + after, caret: before.length };
}

/**
 * Open comments someone else wrote that need `userName`: they mention them, or they are on a
 * card or connection that `userName` created.
 */
export function commentsNeedingAttention(
  comments: readonly BoardComment[],
  userName: string,
  nodes: readonly RoleNode[],
  edges: readonly ConnectionEdge[],
  knownNames: readonly string[],
): BoardComment[] {
  const me = normalize(userName);
  if (!me) {
    return [];
  }
  const ownedTargets = new Set<string>();
  for (const node of nodes) {
    if (normalize(node.createdBy) === me) {
      ownedTargets.add(`node:${node.id}`);
    }
  }
  for (const edge of edges) {
    if (normalize(edge.createdBy) === me) {
      ownedTargets.add(`edge:${edge.id}`);
    }
  }
  return comments.filter((comment) => {
    if (comment.resolved || normalize(comment.author) === me) {
      return false;
    }
    if (ownedTargets.has(`${comment.targetType}:${comment.targetId ?? ''}`)) {
      return true;
    }
    return mentionsName(comment.text, userName, knownNames);
  });
}
