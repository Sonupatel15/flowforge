import type { RoleNode, UpdateNodeInput } from '@flowforge/shared';

/**
 * Masters (reusable linked components): an instance is a node whose `masterId` points at another
 * node on the same sheet, its master. Instances mirror the master's look and content; position,
 * stacking, lock state, links and reactions stay their own. A master is simply a node that
 * instances point at; nothing is stored on the master itself.
 */

/** Fields an instance mirrors from its master. */
export const MASTER_SYNC_FIELDS = [
  'shape',
  'color',
  'icon',
  'fillStyle',
  'strokeStyle',
  'strokeWidth',
  'opacity',
  'fontFamily',
  'fontSize',
  'textAlign',
  'width',
  'height',
  'title',
  'oneLiner',
  'description',
  'category',
  'tags',
  'tableColumns',
  'codeLang',
] as const satisfies ReadonlyArray<keyof RoleNode & keyof UpdateNodeInput>;

export type MasterSyncField = (typeof MASTER_SYNC_FIELDS)[number];

export type MasterPatch = Partial<Pick<RoleNode, MasterSyncField>>;

/** Value equality for the plain JSON values node fields hold (arrays of strings / columns). */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The synced fields where `instance` differs from `master` (empty when it already matches). */
export function masterPatch(master: RoleNode, instance: RoleNode): MasterPatch {
  const patch: Record<string, unknown> = {};
  for (const field of MASTER_SYNC_FIELDS) {
    if (!sameValue(master[field], instance[field])) {
      patch[field] = structuredClone(master[field]);
    }
  }
  return patch as MasterPatch;
}

export function syncedFieldsDiffer(a: RoleNode, b: RoleNode): boolean {
  return MASTER_SYNC_FIELDS.some((field) => !sameValue(a[field], b[field]));
}

/** Ids of nodes that at least one node on the sheet uses as its master. */
export function referencedMasterIds(nodes: RoleNode[]): Set<string> {
  const ids = new Set<string>();
  for (const node of nodes) {
    if (node.masterId) ids.add(node.masterId);
  }
  return ids;
}

/** The node instances of `nodeId` should point at: its own master when it is an instance. */
export function resolveMasterId(nodes: RoleNode[], nodeId: string): string {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const node = byId.get(nodeId);
  if (node?.masterId && byId.has(node.masterId)) return node.masterId;
  return nodeId;
}

export function instancesOf(nodes: RoleNode[], masterId: string): RoleNode[] {
  return nodes.filter((node) => node.masterId === masterId && node.id !== masterId);
}

/** Masters whose synced fields changed between two versions of the same sheet. */
export function changedMasterIds(previous: RoleNode[], next: RoleNode[]): string[] {
  const masters = referencedMasterIds(next);
  if (masters.size === 0) return [];
  const before = new Map(previous.map((node) => [node.id, node]));
  const changed: string[] = [];
  for (const node of next) {
    if (!masters.has(node.id)) continue;
    const old = before.get(node.id);
    if (old && old !== node && syncedFieldsDiffer(old, node)) changed.push(node.id);
  }
  return changed;
}

/** Masters present before and gone now (deleted), which still have instances pointing at them. */
export function deletedMasterIds(previous: RoleNode[], next: RoleNode[]): string[] {
  const remaining = new Set(next.map((node) => node.id));
  const before = new Set(previous.map((node) => node.id));
  return [...referencedMasterIds(next)].filter((id) => before.has(id) && !remaining.has(id));
}

/**
 * Patches that bring the instances of `masterIds` in line with their masters. Locked instances
 * are skipped (locked items are never edited); instances that already match get no patch.
 */
export function instancePatches(
  nodes: RoleNode[],
  masterIds: Iterable<string>,
): Record<string, MasterPatch> {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const wanted = new Set(masterIds);
  const patches: Record<string, MasterPatch> = {};
  for (const node of nodes) {
    if (!node.masterId || !wanted.has(node.masterId) || node.locked || node.id === node.masterId) {
      continue;
    }
    const master = byId.get(node.masterId);
    if (!master) continue;
    const patch = masterPatch(master, node);
    if (Object.keys(patch).length > 0) patches[node.id] = patch;
  }
  return patches;
}

/** Patches that unlink the (unlocked) instances of `masterIds`. */
export function detachPatches(
  nodes: RoleNode[],
  masterIds: Iterable<string>,
): Record<string, { masterId: null }> {
  const wanted = new Set(masterIds);
  const patches: Record<string, { masterId: null }> = {};
  for (const node of nodes) {
    if (node.masterId && wanted.has(node.masterId) && !node.locked) {
      patches[node.id] = { masterId: null };
    }
  }
  return patches;
}
