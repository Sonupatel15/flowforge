import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { api, ApiError } from '@/lib/api';
import { navigateHome, navigateToBoard } from '@/lib/router';
import { isGrantExpired, SHARE_PERMISSION_LABELS } from '@/lib/shareAccess';
import { parseSharedLinkFromHash } from '@/lib/shareUrl';
import { BoardSyncEngine } from '@/lib/syncEngine';
import { useGraphStore } from '@/store/graphStore';
import { usePlatformUiStore } from '@/store/platformUiStore';
import { useUiStore } from '@/store/uiStore';

export type SessionStatus = 'loading' | 'ready' | 'no-boards' | 'error';

export interface BoardSession {
  status: SessionStatus;
  errorMessage: string;
  retry: () => void;
}

const REMOTE_TOAST_THROTTLE_MS = 4000;

/** Loads the board from the URL, keeps it saved and live-updated, and handles missing boards. */
export function useBoardSession(boardId: string | null, readOnly: boolean): BoardSession {
  const [status, setStatus] = useState<SessionStatus>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [attempt, setAttempt] = useState(0);
  const engineRef = useRef<BoardSyncEngine | null>(null);
  const lastRemoteToastRef = useRef(0);

  const retry = useCallback((): void => {
    setAttempt((value) => value + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');

    async function openFirstBoard(): Promise<void> {
      // Zero-backend shared diagram link (#state=...)
      if (window.location.hash.startsWith('#state=')) {
        try {
          const link = await parseSharedLinkFromHash(window.location.hash);
          if (link && !cancelled) {
            const shared = link.board;
            window.history.replaceState(null, '', '/');
            if (isGrantExpired(link.grant, Date.now())) {
              usePlatformUiStore.getState().setExpiredShare({
                sheetName: shared.name,
                expiresAt: link.grant?.expiresAt ?? null,
              });
            } else {
              const created = await api.createBoard({
                ...shared,
                name: `${shared.name} (Shared)`,
              });
              // Links without limits open as an ordinary editable copy, as they always have.
              if (link.grant && (link.grant.permission !== 'edit' || link.grant.expiresAt)) {
                usePlatformUiStore.getState().recordSheetGrant(created.id, link.grant);
              }
              const accessNote = link.grant ? ` (${SHARE_PERMISSION_LABELS[link.grant.permission].toLowerCase()})` : '';
              toast.success(`Opened shared diagram “${shared.name}”${accessNote}`);
              navigateToBoard(created.id, { replace: true, readOnly });
              return;
            }
          }
        } catch {
          toast.error('Could not decode shared diagram link.');
        }
      }

      const boards = await api.listBoards();
      if (cancelled) {
        return;
      }
      const first = boards[0];
      if (first) {
        navigateToBoard(first.id, { replace: true, readOnly });
      } else if (!readOnly) {
        const fresh = await api.createBoard({ name: 'Sheet 1' });
        if (!cancelled) {
          navigateToBoard(fresh.id, { replace: true, readOnly });
        }
      } else {
        useGraphStore.getState().clearBoard();
        setStatus('no-boards');
      }
    }

    async function openBoard(id: string): Promise<void> {
      const board = await api.getBoard(id);
      if (cancelled) {
        return;
      }
      useGraphStore.getState().loadBoard(board);
      useUiStore.getState().setFocus(null);
      useUiStore.getState().stopPresentation();
      useUiStore.getState().setSaveStatus('idle');

      const engine = new BoardSyncEngine(board, readOnly, {
        onStatusChange: (syncStatus) => useUiStore.getState().setSaveStatus(syncStatus),
        onSaveError: (message) =>
          toast.error('Could not save your change', { description: message }),
        onRemoteChange: (actor) => {
          const now = Date.now();
          if (now - lastRemoteToastRef.current < REMOTE_TOAST_THROTTLE_MS) {
            return;
          }
          lastRemoteToastRef.current = now;
          toast.info(actor ? `${actor} updated this board` : 'This board was updated');
        },
        onOfflineEditsRestored: () =>
          toast.info('Syncing edits you made while offline', {
            description: 'They were kept in this browser and are being saved to the server now.',
          }),
        onBoardDeleted: () => {
          toast.warning('This board was deleted by someone else.');
          navigateHome();
        },
      });
      engine.start();
      engineRef.current = engine;
      setStatus('ready');
    }

    const load = boardId ? openBoard(boardId) : openFirstBoard();
    load.catch((error: unknown) => {
      if (cancelled) {
        return;
      }
      if (error instanceof ApiError && error.status === 404) {
        toast.error('That board does not exist any more – opening another one.');
        navigateHome();
        return;
      }
      setErrorMessage(error instanceof Error ? error.message : 'Could not load the board.');
      setStatus('error');
    });

    return () => {
      cancelled = true;
      engineRef.current?.stop();
      engineRef.current = null;
    };
  }, [boardId, readOnly, attempt]);

  useEffect(() => {
    function warnAboutUnsavedChanges(event: BeforeUnloadEvent): void {
      if (engineRef.current?.hasPendingChanges()) {
        event.preventDefault();
      }
    }
    window.addEventListener('beforeunload', warnAboutUnsavedChanges);
    return () => window.removeEventListener('beforeunload', warnAboutUnsavedChanges);
  }, []);

  return { status, errorMessage, retry };
}
