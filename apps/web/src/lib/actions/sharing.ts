/** Share links and the agent instructions (Platform Guide). */
import type { CreateBoardInput } from '@flowforge/shared';
import { toast } from 'sonner';

import { useGraphStore } from '@/store/graphStore';

import { api, isLocalStorageMode } from '../api';
import { downloadText } from '../download';
import { buildBoardUrl } from '../router';
import { buildShareQuery, type ShareGrant } from '../shareAccess';
import { buildCompressedShareUrl } from '../shareUrl';
import { errorMessage } from './shared';

export async function buildCurrentSheetInput(): Promise<CreateBoardInput | null> {
  const state = useGraphStore.getState();
  if (!state.boardId) {
    return null;
  }
  const summary = (await api.listBoards()).find((board) => board.id === state.boardId);
  return {
    name: state.boardName,
    description: state.boardDescription,
    tabColor: summary?.tabColor ?? null,
    folder: summary?.folder ?? null,
    locked: state.boardLocked,
    stories: state.stories,
    comments: state.comments,
    freehandStrokes: state.freehandStrokes,
    customNodeTypes: state.customNodeTypes,
    customEdgeTypes: state.customEdgeTypes,
    healthRules: state.healthRules,
    perspectives: state.perspectives,
    decisions: state.decisions,
    tagStyles: state.tagStyles,
    draftOf: state.draftOf,
    nodes: state.nodes.map(({ boardId: _b, updatedAt: _u, ...rest }) => rest),
    edges: state.edges.map(({ boardId: _b, updatedAt: _u, ...rest }) => rest),
  };
}

/**
 * Copies a share link for the current sheet. With a grant, the link carries the permission and
 * expiry (inside the payload in the static app, in the query string in server mode); without
 * one it is the same link as before permissions existed. Returns the URL, or null on failure.
 */
export async function copyShareLink(grant?: ShareGrant): Promise<string | null> {
  const state = useGraphStore.getState();
  if (!state.boardId) {
    return null;
  }
  let url: string;
  try {
    if (isLocalStorageMode()) {
      const sheet = await buildCurrentSheetInput();
      if (!sheet) return null;
      url = await buildCompressedShareUrl(sheet, grant);
    } else if (grant) {
      url = `${window.location.origin}/board/${encodeURIComponent(state.boardId)}?${buildShareQuery(grant)}`;
    } else {
      url = `${window.location.origin}${buildBoardUrl(state.boardId, true)}`;
    }
  } catch (error) {
    toast.error('Could not create the share link', { description: errorMessage(error) });
    return null;
  }
  try {
    await navigator.clipboard.writeText(url);
    let message = 'View-only link copied';
    if (isLocalStorageMode()) {
      message = 'Shareable link copied (contains the full diagram)';
    } else if (grant) {
      message = 'Share link copied';
    }
    toast.success(message, { description: url.slice(0, 90) + (url.length > 90 ? '…' : '') });
  } catch {
    toast.info('Copy this share link', { description: url.slice(0, 120), duration: 10000 });
  }
  return url;
}

/* ---------- AI agent instructions (Platform Guide) ---------- */

/** The instructions are large and only used from the Guide, so they load on demand. */
export function loadAgentInstructions(): Promise<typeof import('../agentInstructions')> {
  return import('../agentInstructions');
}

export async function downloadAgentInstructions(extension: 'md' | 'txt'): Promise<void> {
  const mimeType = extension === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8';
  try {
    const { AGENT_INSTRUCTIONS_FILE_BASENAME, buildAgentInstructionsMarkdown } =
      await loadAgentInstructions();
    downloadText(
      buildAgentInstructionsMarkdown(),
      `${AGENT_INSTRUCTIONS_FILE_BASENAME}.${extension}`,
      mimeType,
    );
  } catch (error) {
    toast.error('Could not prepare the AI agent instructions', {
      description: errorMessage(error),
    });
    return;
  }
  toast.success('Downloaded AI agent instructions', {
    description: 'Give it to your AI agent, then import the file it returns.',
  });
}

export async function copyAgentInstructions(): Promise<void> {
  try {
    const { buildAgentInstructionsMarkdown } = await loadAgentInstructions();
    await navigator.clipboard.writeText(buildAgentInstructionsMarkdown());
    toast.success('AI agent instructions copied — paste them into your AI agent');
  } catch (error) {
    toast.error('Could not copy to clipboard — use Download instead', {
      description: errorMessage(error),
    });
  }
}

export async function downloadAgentExampleWorkbook(): Promise<void> {
  try {
    const { AGENT_EXAMPLE_FILE_NAME, buildAgentExampleWorkbook } = await loadAgentInstructions();
    downloadText(
      JSON.stringify(buildAgentExampleWorkbook(), null, 2),
      AGENT_EXAMPLE_FILE_NAME,
      'application/json',
    );
  } catch (error) {
    toast.error('Could not prepare the example workbook', { description: errorMessage(error) });
    return;
  }
  toast.success('Downloaded example workbook', {
    description: 'Import it via Import → Import file… to see every supported feature.',
  });
}
