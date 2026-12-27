import { usePlatformUiStore } from '@/store/platformUiStore';

import { api } from './api';
import { navigateHome, navigateToBoard } from './router';
import { isGrantExpired } from './shareAccess';

/** Deletes a sheet that was opened from a share link, together with its stored grant. */
export async function removeSharedCopy(boardId: string): Promise<void> {
  await api.deleteBoard(boardId);
  usePlatformUiStore.getState().forgetSheetGrant(boardId);
  navigateHome();
}

/** Opens the person's first sheet that is not an expired shared copy (creating one if needed). */
export async function openOwnSheet(): Promise<void> {
  const grants = usePlatformUiStore.getState().sheetGrants;
  const boards = await api.listBoards();
  const usable = boards.find((board) => !isGrantExpired(grants[board.id] ?? null, Date.now()));
  if (usable) {
    navigateToBoard(usable.id);
    return;
  }
  const fresh = await api.createBoard({ name: 'Sheet 1' });
  navigateToBoard(fresh.id);
}
