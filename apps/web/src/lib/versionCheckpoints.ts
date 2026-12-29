import type { BoardVersion, ConnectionEdge, RoleNode } from '@flowforge/shared';

import { createId, nowIso } from './utils';

/** Checkpoints kept per sheet; the oldest drop off first. */
export const MAX_VERSIONS = 30;

export function makeCheckpoint(
  name: string,
  nodes: RoleNode[],
  edges: ConnectionEdge[],
): BoardVersion {
  return { id: createId(), name: name.slice(0, 120), createdAt: nowIso(), nodes, edges };
}

/** Puts `version` first and trims the list to MAX_VERSIONS. */
export function withCheckpoint(versions: BoardVersion[], version: BoardVersion): BoardVersion[] {
  return [version, ...versions].slice(0, MAX_VERSIONS);
}
