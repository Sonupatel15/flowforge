import type { Board, RoleNode, UpdateNodeInput } from '@flowforge/shared';

/**
 * Shared model elements: nodes with the same `modelId` on different sheets are one element of the
 * architecture model. A draft sheet links its copies back to the original nodes with a
 * `draft:<original node id>` modelId (see lib/model/drafts.ts); those links are not model elements.
 */

export const DRAFT_LINK_PREFIX = 'draft:';

/** Longest modelId the schema accepts. */
export const MAX_MODEL_ID_LENGTH = 80;

export function isDraftLink(modelId: string | null | undefined): boolean {
  return typeof modelId === 'string' && modelId.startsWith(DRAFT_LINK_PREFIX);
}

/** The node's model element id, or null when it is not linked (draft links do not count). */
export function modelKeyOf(node: Pick<RoleNode, 'modelId'>): string | null {
  const { modelId } = node;
  if (!modelId || isDraftLink(modelId)) {
    return null;
  }
  return modelId;
}

export interface ModelAppearance {
  boardId: string;
  boardName: string;
  nodeIds: string[];
}

export interface ModelElement {
  modelId: string;
  /** The most recently edited node of the element; its title/category/icon represent it. */
  representative: RoleNode;
  appearances: ModelAppearance[];
  /** Nodes across all sheets. */
  total: number;
  /** Distinct titles across the sheets (more than one = the copies have drifted apart). */
  titles: string[];
}

export interface GroupOptions {
  /** Draft sheets are work in progress; leave them out unless asked. */
  includeDrafts?: boolean;
}

type CatalogueBoard = Pick<Board, 'id' | 'name' | 'nodes'> & { draftOf?: string | null };

/** Groups every linked node of the workbook by modelId, sorted by title. */
export function groupModelElements(
  boards: CatalogueBoard[],
  { includeDrafts = false }: GroupOptions = {},
): ModelElement[] {
  const byModelId = new Map<string, ModelElement>();
  for (const board of boards) {
    if (!includeDrafts && board.draftOf) continue;
    for (const node of board.nodes) {
      const modelId = modelKeyOf(node);
      if (!modelId) continue;
      let element = byModelId.get(modelId);
      if (!element) {
        element = { modelId, representative: node, appearances: [], total: 0, titles: [] };
        byModelId.set(modelId, element);
      }
      let appearance = element.appearances.find((item) => item.boardId === board.id);
      if (!appearance) {
        appearance = { boardId: board.id, boardName: board.name, nodeIds: [] };
        element.appearances.push(appearance);
      }
      appearance.nodeIds.push(node.id);
      element.total += 1;
      if (!element.titles.includes(node.title)) element.titles.push(node.title);
      if (node.updatedAt > element.representative.updatedAt) element.representative = node;
    }
  }
  return [...byModelId.values()].sort((a, b) =>
    a.representative.title.localeCompare(b.representative.title),
  );
}

/** Fields "Sync from this node" copies to the element's other nodes. */
export const SYNCED_FIELDS = [
  'title',
  'description',
  'oneLiner',
  'category',
  'icon',
  'tags',
] as const;

/** The patch that makes `target` match `source` on the synced fields; null when they already match. */
export function syncPatch(source: RoleNode, target: RoleNode): UpdateNodeInput | null {
  const patch: UpdateNodeInput = {};
  let changed = false;
  for (const field of SYNCED_FIELDS) {
    if (JSON.stringify(source[field]) !== JSON.stringify(target[field])) {
      Object.assign(patch, { [field]: source[field] });
      changed = true;
    }
  }
  return changed ? patch : null;
}

/** A fresh node (for insertElements) copying the element's content and look, linked by modelId. */
export function placementCopy(
  source: RoleNode,
  position: RoleNode['position'],
  id: string,
  createdBy: string,
): Omit<RoleNode, 'boardId' | 'updatedAt'> {
  const { boardId: _boardId, updatedAt: _updatedAt, ...rest } = source;
  return {
    ...rest,
    id,
    position,
    locked: false,
    groupId: null,
    hidden: false,
    reactions: {},
    reactors: {},
    createdBy,
  };
}
