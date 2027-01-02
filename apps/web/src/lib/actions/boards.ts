/** Sheets and stories: create, rename, duplicate, delete, and drill-down links between sheets. */
import type { Story } from '@flowforge/shared';
import { toast } from 'sonner';

import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

import { api, ApiError } from '../api';
import { spreadForReadability } from '../importLayout';
import { navigateHome, navigateToBoard } from '../router';
import { useSessionStore } from '../session';
import type { ArchitectureTemplate } from '../systemDesignLibrary';
import { createId } from '../utils';
import { errorMessage } from './shared';

/* ---------- Boards ---------- */

/** A guest at the browser sheet limit gets a "Sign in" button on the error toast. */
function toastCreateSheetError(title: string, error: unknown): void {
  const { auth, user } = useSessionStore.getState();
  const canSignIn = error instanceof ApiError && error.code === 'sheet-limit' && auth?.enabled && !user;
  toast.error(title, {
    description: errorMessage(error),
    ...(canSignIn
      ? { action: { label: 'Sign in', onClick: () => useSessionStore.getState().openDialog('sign-in') } }
      : {}),
  });
}

export async function createBoard(name: string): Promise<void> {
  try {
    const board = await api.createBoard({ name });
    navigateToBoard(board.id);
    toast.success(`Created “${board.name}”`);
  } catch (error) {
    toastCreateSheetError('Could not create the sheet', error);
  }
}

export async function createBoardFromTemplate(template: ArchitectureTemplate): Promise<void> {
  try {
    // Templates are drawn compactly; spread them so every arrow and its label stays readable.
    const payload = spreadForReadability(template.build());
    const existingNames = new Set((await api.listBoards()).map((b) => b.name));
    let name = payload.name;
    let suffix = 2;
    while (existingNames.has(name)) {
      name = `${payload.name} (${suffix++})`;
    }
    const board = await api.createBoard({ ...payload, name });
    navigateToBoard(board.id);
    toast.success(`Created sheet from “${template.name}”`);
  } catch (error) {
    toastCreateSheetError('Could not create sheet from template', error);
  }
}

export async function duplicateBoardById(boardId: string): Promise<void> {
  try {
    const copy = await api.duplicateBoard(boardId);
    navigateToBoard(copy.id);
    toast.success(`Duplicated as “${copy.name}”`);
  } catch (error) {
    toastCreateSheetError('Could not duplicate sheet', error);
  }
}

export async function renameBoardById(boardId: string, name: string): Promise<void> {
  try {
    const board = await api.updateBoard(boardId, { name });
    if (useGraphStore.getState().boardId === boardId) {
      useGraphStore.getState().setBoardMeta({ name: board.name });
    }
    toast.success('Sheet renamed');
  } catch (error) {
    toast.error('Could not rename sheet', { description: errorMessage(error) });
  }
}

export async function deleteBoardById(boardId: string): Promise<void> {
  try {
    await api.deleteBoard(boardId);
    toast.success('Sheet deleted');
    if (useGraphStore.getState().boardId === boardId) {
      navigateHome();
    }
  } catch (error) {
    toast.error('Could not delete sheet', { description: errorMessage(error) });
  }
}

export async function renameBoard(name: string): Promise<void> {
  const { boardId, setBoardMeta } = useGraphStore.getState();
  if (!boardId) {
    return;
  }
  try {
    const board = await api.updateBoard(boardId, { name });
    setBoardMeta({ name: board.name });
    toast.success('Board renamed');
  } catch (error) {
    toast.error('Could not rename the board', { description: errorMessage(error) });
  }
}

export async function updateBoardDescription(description: string): Promise<void> {
  const { boardId, setBoardMeta } = useGraphStore.getState();
  if (!boardId) {
    return;
  }
  setBoardMeta({ description });
  try {
    await api.updateBoard(boardId, { description });
  } catch (error) {
    toast.error('Could not save the description', { description: errorMessage(error) });
  }
}

export async function deleteCurrentBoard(): Promise<void> {
  const { boardId, boardName } = useGraphStore.getState();
  if (!boardId) {
    return;
  }
  try {
    await api.deleteBoard(boardId);
    toast.success(`Deleted “${boardName}”`);
    navigateHome();
  } catch (error) {
    toast.error('Could not delete the board', { description: errorMessage(error) });
  }
}

interface SaveStoriesOptions {
  successMessage?: string;
  /** Shown as an Undo button on the success toast. */
  undo?: () => void;
}

export async function saveStories(
  stories: Story[],
  { successMessage = 'Stories saved', undo }: SaveStoriesOptions = {},
): Promise<boolean> {
  const { boardId, setStories } = useGraphStore.getState();
  if (!boardId) {
    return false;
  }
  try {
    const board = await api.updateBoard(boardId, { stories });
    setStories(board.stories);
    toast.success(successMessage, undo ? { action: { label: 'Undo', onClick: undo } } : undefined);
    return true;
  } catch (error) {
    toast.error('Could not save the stories', { description: errorMessage(error) });
    return false;
  }
}

/** Deletes one saved story right away; the toast offers Undo, which restores the previous list. */
export async function deleteStory(storyId: string): Promise<void> {
  const previous = useGraphStore.getState().stories;
  const story = previous.find((candidate) => candidate.id === storyId);
  if (!story) {
    return;
  }
  await saveStories(
    previous.filter((candidate) => candidate.id !== storyId),
    {
      successMessage: `Deleted story “${story.name}”`,
      undo: () => void saveStories(previous, { successMessage: 'Story restored' }),
    },
  );
}

/** Story names are short text on the server (max 200 characters). */
const STORY_NAME_MAX = 200;

/** Copies a story (fresh ids) right after the original, named “… (copy)”; the toast offers Undo. */
export async function duplicateStory(storyId: string): Promise<void> {
  const previous = useGraphStore.getState().stories;
  const index = previous.findIndex((candidate) => candidate.id === storyId);
  if (index < 0) {
    return;
  }
  const original = previous[index];
  const taken = new Set(previous.map((story) => story.name));
  const base = original.name.slice(0, STORY_NAME_MAX - 12);
  let name = `${base} (copy)`;
  for (let suffix = 2; taken.has(name); suffix += 1) {
    name = `${base} (copy ${suffix})`;
  }
  const copy: Story = {
    ...original,
    id: createId(),
    name,
    steps: original.steps.map((step) => ({ ...step, id: createId() })),
  };
  const next = [...previous.slice(0, index + 1), copy, ...previous.slice(index + 1)];
  await saveStories(next, {
    successMessage: `Duplicated as “${name}”`,
    undo: () => void saveStories(previous, { successMessage: 'Duplicate removed' }),
  });
}

export async function renameStory(storyId: string, name: string): Promise<void> {
  const previous = useGraphStore.getState().stories;
  const story = previous.find((candidate) => candidate.id === storyId);
  const trimmed = name.trim().slice(0, STORY_NAME_MAX);
  if (!story || !trimmed || trimmed === story.name) {
    return;
  }
  await saveStories(
    previous.map((candidate) =>
      candidate.id === storyId ? { ...candidate, name: trimmed } : candidate,
    ),
    {
      successMessage: `Renamed to “${trimmed}”`,
      undo: () => void saveStories(previous, { successMessage: 'Name restored' }),
    },
  );
}

/* ---------- Drill-down links between sheets ---------- */

/** Opens the sheet a node drills down into (an id, or `name:<sheet>` after an import). */
export async function openLinkedBoard(linkedBoardId: string): Promise<void> {
  try {
    const boards = await api.listBoards();
    const target = linkedBoardId.startsWith('name:')
      ? boards.find((board) => board.name === linkedBoardId.slice(5))
      : boards.find((board) => board.id === linkedBoardId);
    if (!target) {
      toast.error('The linked sheet no longer exists', {
        description: 'Pick another sheet in the node’s Details panel.',
      });
      return;
    }
    const { boardId, boardName } = useGraphStore.getState();
    if (boardId) {
      useUiStore.getState().pushBreadcrumb({ boardId, name: boardName });
    }
    navigateToBoard(target.id);
  } catch (error) {
    toast.error('Could not open the linked sheet', { description: errorMessage(error) });
  }
}
