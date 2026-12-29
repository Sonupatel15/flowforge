/** Drill-down links between sheets during import (imported sheets get new ids). */
import type { CreateBoardInput } from '@flowforge/shared';

/**
 * Re-points drill-down links that target another sheet of the same import at that sheet's new
 * name (`name:<sheet>`), since sheets get new ids when they are created.
 */
export function remapLinkedBoards(
  sheets: CreateBoardInput[],
  finalNames: string[],
): CreateBoardInput[] {
  const nameById = new Map<string, string>();
  sheets.forEach((sheet, index) => {
    if (sheet.id) nameById.set(sheet.id, finalNames[index]);
  });
  if (nameById.size === 0) return sheets;
  return sheets.map((sheet) => ({
    ...sheet,
    nodes: (sheet.nodes ?? []).map((node) => {
      const target = node.linkedBoardId ? nameById.get(node.linkedBoardId) : undefined;
      return target ? { ...node, linkedBoardId: `name:${target}` } : node;
    }),
  }));
}

/**
 * Drill-down links that point at a sheet by name (`name:<sheet>`) and the real sheet id they
 * resolve to. Sheets created by this import win over older sheets with the same name.
 */
export function resolveNameLinks(
  created: Array<{
    id: string;
    name: string;
    nodes: Array<{ id: string; linkedBoardId?: string | null }>;
  }>,
  existing: Array<{ id: string; name: string }>,
): Array<{ nodeId: string; linkedBoardId: string }> {
  const idByName = new Map<string, string>();
  for (const board of existing) {
    if (!idByName.has(board.name)) idByName.set(board.name, board.id);
  }
  for (const board of created) idByName.set(board.name, board.id);
  const updates: Array<{ nodeId: string; linkedBoardId: string }> = [];
  for (const board of created) {
    for (const node of board.nodes) {
      if (!node.linkedBoardId?.startsWith('name:')) continue;
      const targetId = idByName.get(node.linkedBoardId.slice(5));
      if (targetId) updates.push({ nodeId: node.id, linkedBoardId: targetId });
    }
  }
  return updates;
}
