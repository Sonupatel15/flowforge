/** Sheet model metadata: architecture decision records and tag-style themes. */
import type { DecisionRecord, TagStyle } from '@flowforge/shared';
import { toast } from 'sonner';

import { useGraphStore } from '@/store/graphStore';

import { api } from '../api';
import { downloadText } from '../download';
import {
  decisionFileName,
  decisionsToMarkdown,
  decisionToMarkdown,
  type ElementLabel,
  elementLabel,
} from '../model/decisions';
import { serializeTagStyleTheme, tagStylePatches } from '../model/tagStyles';
import { slugify } from '../utils';
import { errorMessage } from './shared';

/* ---------- Decision records ---------- */

/** Saves the sheet's decision records; returns false (after a toast) when saving failed. */
export async function saveDecisions(decisions: DecisionRecord[]): Promise<boolean> {
  const { boardId } = useGraphStore.getState();
  if (!boardId) return false;
  try {
    const board = await api.updateBoard(boardId, { decisions });
    useGraphStore.getState().setSheetModelMeta({ decisions: board.decisions ?? decisions });
    return true;
  } catch (error) {
    toast.error('Could not save decisions', { description: errorMessage(error) });
    return false;
  }
}

function currentLabelOf(): (elementId: string) => ElementLabel {
  const { nodes, edges } = useGraphStore.getState();
  return (elementId) => elementLabel(elementId, nodes, edges);
}

export function exportDecisionMarkdown(decision: DecisionRecord): void {
  downloadText(
    decisionToMarkdown(decision, currentLabelOf()),
    decisionFileName(decision),
    'text/markdown',
  );
}

export function exportAllDecisionsMarkdown(): void {
  const { decisions, boardName } = useGraphStore.getState();
  if (decisions.length === 0) {
    toast.info('This sheet has no decisions to export');
    return;
  }
  downloadText(
    decisionsToMarkdown(decisions, currentLabelOf(), boardName),
    `${slugify(boardName)}-decisions.md`,
    'text/markdown',
  );
}

/* ---------- Tag styles ---------- */

/** Saves the sheet's tag styles; returns false (after a toast) when saving failed. */
export async function saveTagStyles(tagStyles: TagStyle[]): Promise<boolean> {
  const { boardId } = useGraphStore.getState();
  if (!boardId) return false;
  try {
    const board = await api.updateBoard(boardId, { tagStyles });
    useGraphStore.getState().setSheetModelMeta({ tagStyles: board.tagStyles ?? tagStyles });
    return true;
  } catch (error) {
    toast.error('Could not save tag styles', { description: errorMessage(error) });
    return false;
  }
}

/** Restyles every node carrying a styled tag as one undo step; locked nodes are skipped. */
export function applyTagStylesToSheet(styles: TagStyle[]): void {
  const state = useGraphStore.getState();
  if (state.boardLocked) {
    toast.error('This sheet is locked', { description: 'Unlock it to apply tag styles.' });
    return;
  }
  const { patches, skippedLocked } = tagStylePatches(state.nodes, styles);
  // Same history key for every patch: the store merges them into one undo step.
  const historyKey = `tag-styles-${Date.now()}`;
  for (const { id, patch } of patches) state.updateNode(id, patch, historyKey);
  const locked = skippedLocked > 0 ? ` (${skippedLocked} locked skipped)` : '';
  if (patches.length === 0) {
    toast.info(`No nodes needed restyling${locked}`);
    return;
  }
  toast.success(`Restyled ${patches.length} node${patches.length === 1 ? '' : 's'}${locked}`);
}

export function exportTagStyleTheme(styles: TagStyle[]): void {
  const { boardName } = useGraphStore.getState();
  downloadText(
    serializeTagStyleTheme(styles),
    `${slugify(boardName)}-tag-styles.json`,
    'application/json',
  );
}
