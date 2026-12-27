import { create } from 'zustand';

import { readSheetGrants, type ShareGrant, writeSheetGrants } from '@/lib/shareAccess';

/** A share link that had already expired when someone opened it. */
export interface ExpiredShareNotice {
  sheetName: string;
  expiresAt: string | null;
}

function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * UI state for sharing, templates, offline/install and the undo-history panel. Kept apart from
 * uiStore so these features stay self-contained.
 */
export interface PlatformUiState {
  shareDialogOpen: boolean;
  saveTemplateOpen: boolean;
  historyPanelOpen: boolean;
  /** Grants of sheets opened from share links (by local sheet id). */
  sheetGrants: Record<string, ShareGrant>;
  expiredShare: ExpiredShareNotice | null;

  setShareDialogOpen: (open: boolean) => void;
  setSaveTemplateOpen: (open: boolean) => void;
  setHistoryPanelOpen: (open: boolean) => void;
  recordSheetGrant: (boardId: string, grant: ShareGrant) => void;
  forgetSheetGrant: (boardId: string) => void;
  setExpiredShare: (notice: ExpiredShareNotice | null) => void;
}

export const usePlatformUiStore = create<PlatformUiState>()((set, get) => ({
  shareDialogOpen: false,
  saveTemplateOpen: false,
  historyPanelOpen: false,
  sheetGrants: (() => {
    const storage = browserStorage();
    return storage ? readSheetGrants(storage) : {};
  })(),
  expiredShare: null,

  setShareDialogOpen: (shareDialogOpen) => set({ shareDialogOpen }),
  setSaveTemplateOpen: (saveTemplateOpen) => set({ saveTemplateOpen }),
  setHistoryPanelOpen: (historyPanelOpen) => set({ historyPanelOpen }),
  recordSheetGrant: (boardId, grant) => {
    const sheetGrants = { ...get().sheetGrants, [boardId]: grant };
    set({ sheetGrants });
    const storage = browserStorage();
    if (storage) writeSheetGrants(storage, sheetGrants);
  },
  forgetSheetGrant: (boardId) => {
    const { [boardId]: _removed, ...sheetGrants } = get().sheetGrants;
    set({ sheetGrants });
    const storage = browserStorage();
    if (storage) writeSheetGrants(storage, sheetGrants);
  },
  setExpiredShare: (expiredShare) => set({ expiredShare }),
}));
